/**
 * Introduced Bills Extractor
 *
 * Two things from the Congress.gov API, independent of roll-call votes:
 *
 *   listBills()              Congress.gov's own list of the bills of a Congress, with
 *                            the title and the last action each has today.
 *   extractIntroducedBills() everything about the bills that changed since Congress's
 *                            bulk files saw them last (billFacts.ts): above all those
 *                            of the last day. This lets the app surface bills like
 *                            "Artificial Intelligence Data Center Moratorium Act" the
 *                            moment they're introduced, before any vote.
 *
 * For each of these it fetches
 * /bill/{congress}/{type}/{number} to get the true introducedDate, the full title,
 * sponsor and policyArea, then its committees and cosponsors. It emits Bill[] in the
 * same shape transform.ts produces, so the existing loader (with its
 * summary/crs_summary/policy_area preservation) handles upserts unchanged.
 *
 * A bill is asked for every night until all of it has been read after the day of its
 * last change, here or in the files: Congress.gov can fail for days, the files are
 * months behind with some bills, and in the first days of a Congress, or on a night
 * they cannot be read, there are none. The title and the stage come from the list
 * every night.
 *
 * Failure mode: best-effort. Detail fetch errors fall back to list data and
 * are logged but not fatal: the vote pipeline must not regress if this fails.
 */

import { getCurrentCongress } from '../shared/congressCalendar.js';
import type {
  Bill,
  BillCommitteeRouting,
  BillCosponsor,
  ETLConfig,
} from './types.js';
import { committeeRoutings, cosponsorRows, dayOf, isWholeBill, isWholeCommittee, isWholeCosponsor, lastChange, partOf, type CommitteeItem, type CosponsorItem } from './billRows.js';
import {
  BILL_TYPES,
  fetchCongressApi,
  generateBillId,
  getBillSourceUrl,
  logger,
  retry,
  type BillType,
} from './utils.js';
import { deriveLegislativeStage } from '../shared/legislativeStage.js';
import { lookupCommittee } from './data/committees.js';

// =============================================================================
// CONFIG
// =============================================================================

const DAYS_BACK = 100;

// Hard safety caps. Something procedural can touch thousands of older bills in a
// day, so the detail calls of a run are limited too. The busiest list, hr, had
// 11,623 bills in December 2026.
const LIST_PAGE_SIZE = 250;
const MAX_LIST_PAGES_PER_TYPE = 80;   // up to 20,000 bills per type per run
const MAX_DETAIL_CALLS = 1000;        // ~3.5 min at the 200 ms global rate limit

// =============================================================================
// API RESPONSE SHAPES (subset of Congress.gov fields we actually use)
// =============================================================================

/** A bill as Congress.gov lists it today. */
export interface ListedBill {
  congress: number;
  type: string;
  number: number;
  title?: string;
  introducedDate?: string;
  updateDate?: string;
  latestAction?: { actionDate?: string; text?: string };
  originChamber?: string;
  url?: string;
}

export type ListedBills = ReadonlyMap<string, ListedBill>;

interface BillListResponse {
  bills?: ListedBill[];
  pagination?: { count?: number; next?: string };
}

interface SponsorItem {
  bioguideId?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  party?: string;
  state?: string;
  district?: number;
}

interface BillDetailResponse {
  bill?: {
    congress: number;
    type: string;
    number: number;
    title?: string;
    introducedDate?: string;
    updateDate?: string;
    updateDateIncludingText?: string;
    policyArea?: { name?: string };
    latestAction?: { actionDate?: string; text?: string };
    sponsors?: SponsorItem[];
    // Left out when there are none.
    committees?: Counted;
    cosponsors?: Counted;
  };
}

/** How long Congress.gov says a list is. Those who withdrew are in the list of cosponsors too, and only in the second number: H.R. 3321 has 19 rows, and says 18 and 19. */
interface Counted {
  count?: number;
  countIncludingWithdrawnCosponsors?: number;
}

type ListItem = CommitteeItem & CosponsorItem;
/** One of the two lists of a bill, and whether this is all of it, as it is now. */
interface BillList<T> { rows: T[]; whole: boolean }

/** Whether that is the list we got. A server that is behind can still have the one from before, without a member, or without the day one withdrew. For all 77 lists looked at in December 2026 both numbers were exact. */
function addsUp(rows: ListItem[], says: Counted = {}): boolean {
  const active = rows.filter((row) => !row.sponsorshipWithdrawnDate).length;
  return (says.count ?? active) === active && (says.countIncludingWithdrawnCosponsors ?? rows.length) === rows.length;
}

/** One page of one of the two lists. */
interface BillPartResponse {
  committees?: CommitteeItem[];
  cosponsors?: CosponsorItem[];
  pagination?: Counted;
}

export interface IntroducedBillsResult {
  bills: Bill[];
  routings: BillCommitteeRouting[];
  cosponsors: BillCosponsor[];
  unknownCommitteeCodes: Array<{ committee_code: string; subcommittee_code: string | null }>;
  /** How new the record of each bill is that was read, or of which a part was (partOf), for rememberDates (billFacts.ts). */
  dates: Map<string, number>;
  stats: {
    listed: number;
    unchanged: number;
    detailed: number;
    emitted: number;
    routingsEmitted: number;
    cosponsorsEmitted: number;
    errors: string[];
  };
}

export interface ExtractIntroducedBillsOptions {
  congress?: number;
  billTypes?: ReadonlyArray<BillType>;
  /** The list, when it has been read already (listBills). */
  list?: ListedBills;
  /** The bills the bulk files' step has seen to a moment ago (syncBillFacts). */
  inFiles?: ReadonlySet<string>;
  /** What is remembered of each bill's record (readDates in billFacts.ts). */
  known?: ReadonlyMap<string, number>;
  /** Bills to ask for although nothing changed: the files lack a row of them that we have (takeOut in billFacts.ts). */
  askAgain?: ReadonlySet<string>;
  /**
   * Only bills that changed in this many days. Use null for a full
   * Congress/type listing, which is what the historical bill backfill needs.
   */
  daysBack?: number | null;
  maxListPagesPerType?: number;
  maxDetailCalls?: number;
  includeCommittees?: boolean;
  includeCosponsors?: boolean;
  /**
   * Wall-clock time (ms since epoch) after which no new Congress.gov request
   * starts. Listing stops, and bills not yet detailed get only what the list
   * has, the same as bills past the detail-call budget. Used by the
   * daily job so a slow Congress.gov cannot push it past its time limit.
   */
  deadline?: number;
}

// =============================================================================
// MAIN
// =============================================================================

/**
 * Congress.gov's own list of bills, by our id. Without `daysBack` all bills of the
 * Congress: some 85 requests at the end of its second year. The list is sorted by
 * the day of the last change, and it moves while it is read, so a few bills can be
 * missing. A list that cannot be read to its end gives what it had, and an error.
 */
export async function listBills(
  config: Pick<ETLConfig, 'congressApiKey'>,
  { congress, billTypes = BILL_TYPES, daysBack = null, maxListPagesPerType = MAX_LIST_PAGES_PER_TYPE, deadline = Number.POSITIVE_INFINITY }:
    { congress: number } & Pick<ExtractIntroducedBillsOptions, 'billTypes' | 'daysBack' | 'maxListPagesPerType' | 'deadline'>
): Promise<{ bills: Map<string, ListedBill>; errors: string[] }> {
  const dateRange = daysBack == null ? null : getDateTimeRange(daysBack);
  const bills = new Map<string, ListedBill>();
  const errors: string[] = [];
  logger.info(`Listing bills: congress=${congress}, ${dateRange ? `window=${dateRange.fromDateTime} → ${dateRange.toDateTime}` : 'full Congress listing'}`);

  for (const type of billTypes) {
    for (let page = 0; page < maxListPagesPerType; page++) {
      const offset = page * LIST_PAGE_SIZE;
      if (Date.now() >= deadline) {
        errors.push(`list ${type} page ${page}: stopped at the time limit`);
        logger.warn(`Time limit reached while listing ${type} at offset ${offset}; listing stopped`);
        return { bills, errors };
      }
      let listed: ListedBill[];
      try {
        const response = await retry(() =>
          fetchCongressApi<BillListResponse>(`/bill/${congress}/${type}`, config.congressApiKey, {
            // A real space. Congress.gov ignores "updateDate+desc" without an error.
            sort: 'updateDate desc',
            limit: LIST_PAGE_SIZE,
            offset,
            ...dateRange,
          }),
          3, 1000, () => Date.now() < deadline
        );
        listed = response.bills ?? [];
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        errors.push(`list ${type} page ${page}: ${message}`);
        logger.warn(`List failed for ${type} at offset ${offset}: ${message}`);
        break;
      }
      for (const b of listed) {
        if (b.type == null || b.number == null || b.congress !== congress) continue;
        const id = generateBillId(b.congress, b.type, b.number);
        if (!bills.has(id)) bills.set(id, b);
      }
      if (listed.length < LIST_PAGE_SIZE) break;
    }
  }
  logger.info(`Listed ${bills.size} bills across ${billTypes.length} types`);
  return { bills, errors };
}

export async function extractIntroducedBills(
  config: ETLConfig,
  options: ExtractIntroducedBillsOptions = {}
): Promise<IntroducedBillsResult> {
  const stats = {
    listed: 0,
    unchanged: 0,
    detailed: 0,
    emitted: 0,
    routingsEmitted: 0,
    cosponsorsEmitted: 0,
    errors: [] as string[],
  };
  const routings: BillCommitteeRouting[] = [];
  const cosponsors: BillCosponsor[] = [];
  const unknownCommitteeCodes = new Map<string, { committee_code: string; subcommittee_code: string | null }>();
  const dates = new Map<string, number>();
  const today = dayOf(new Date().getTime());

  const congress = options.congress ?? getCurrentCongress();
  const billTypes = options.billTypes ?? BILL_TYPES;
  const daysBack = options.daysBack === undefined ? DAYS_BACK : options.daysBack;
  const maxDetailCalls = options.maxDetailCalls ?? MAX_DETAIL_CALLS;
  const includeCommittees = options.includeCommittees ?? true;
  const includeCosponsors = options.includeCosponsors ?? true;
  const deadline = options.deadline ?? Number.POSITIVE_INFINITY;
  const outOfTime = () => Date.now() >= deadline;
  // retry() normally tries every error three times; past the deadline a
  // failed request is not tried again, so one request at most runs over.
  const retryInTime = () => !outOfTime();
  /** One of the lists of a bill, of which its record and each page say how long it is. Congress.gov gives 20 rows unless asked for more, and never more than 250. */
  const fetchList = async <T extends CommitteeItem | CosponsorItem>(endpoint: string, rowsOf: (page: BillPartResponse) => T[] | undefined, isWhole: (row: T) => boolean, says?: Counted): Promise<BillList<T>> => {
    const rows: T[] = [];
    const said = [says];
    for (;;) {
      try {
        if (outOfTime()) throw new Error('stopped at the time limit');
        const page = await retry(() =>
          fetchCongressApi<BillPartResponse>(endpoint, config.congressApiKey, { limit: LIST_PAGE_SIZE, offset: rows.length }),
          3, 1000, retryInTime
        );
        const more = rowsOf(page) ?? [];
        rows.push(...more);
        said.push(page.pagination);
        if (more.length < LIST_PAGE_SIZE) {
          return { rows, whole: said.every((each) => addsUp(rows, each)) && rows.every(isWhole) };
        }
      } catch (err) {
        // The pages that came are worth having.
        if (!rows.length) throw err;
        return { rows, whole: false };
      }
    }
  };
  const changedSince = daysBack == null ? '' : getDateTimeRange(daysBack).fromDateTime.slice(0, 10);

  // -------- Phase 1: the list --------
  let candidates = options.list;
  if (!candidates) {
    const listing = await listBills(config, { congress, billTypes, daysBack, maxListPagesPerType: options.maxListPagesPerType, deadline });
    candidates = listing.bills;
    stats.errors.push(...listing.errors);
  }
  stats.listed = candidates.size;

  // -------- Phase 2: per-bill detail fetch for true introducedDate + policyArea --------
  const bills: Bill[] = [];
  let detailBudget = maxDetailCalls;
  let skippedForBudget = 0;
  let skippedForTime = 0;

  // First what is not here whole, then what changed since, of all kinds of bills and
  // the newest first: a limit can end this early.
  const held = (id: string) => options.known?.get(id) ?? 0;
  const missing = (id: string) => !held(id) || !Number.isInteger(held(id));
  const changedOn = (bill: ListedBill) => bill.updateDate ?? '9999';
  const inOrder = [...candidates].sort(([idA, a], [idB, b]) => Number(missing(idB)) - Number(missing(idA)) || changedOn(b).localeCompare(changedOn(a)));
  for (const [id, listItem] of inOrder) {
    const inFiles = options.inFiles?.has(id) ?? false;
    // The list has the day of the last change, the start of it in UTC here.
    const listedDay = Date.parse(listItem.updateDate?.slice(0, 10) ?? '');
    const isRead = !missing(id) && held(id) >= listedDay && !options.askAgain?.has(id);
    const ask = !isRead && detailBudget > 0 && !outOfTime();
    if (isRead) stats.unchanged++;
    else if (!ask && detailBudget > 0) skippedForTime++;
    else if (!ask) skippedForBudget++;
    // Asked for or not, a bill gets the title and the stage it has on the list. The files'
    // step has seen to its own, and what changed long ago has had them for long.
    if (!ask && (inFiles || changedOn(listItem) < changedSince)) continue;
    const congressNum = listItem.congress;
    const typeLower = listItem.type.toLowerCase();
    const number = listItem.number;

    let title: string | null = listItem.title?.trim() || null;
    let introducedAt: string | null = null;
    let policyArea: string | null = null;
    let sponsor: SponsorItem | null = null;
    let billCommittees: BillList<CommitteeItem> | null = null;
    let billCosponsors: BillList<CosponsorItem> | null = null;

    if (ask) {
      detailBudget--;
      let d: BillDetailResponse['bill'];
      try {
        const detail = await retry(() =>
          fetchCongressApi<BillDetailResponse>(
            `/bill/${congressNum}/${typeLower}/${number}`,
            config.congressApiKey
          ),
          3, 1000, retryInTime
        );
        const { bill } = detail;
        if (!bill?.type || generateBillId(bill.congress, bill.type, bill.number) !== id) throw new Error('an answer without the bill');
        d = bill;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Falls back to list data; one detail failure isn't fatal.
        logger.debug(`Detail fetch failed for ${id}: ${message}`);
        if (stats.errors.length < 20) stats.errors.push(`detail ${id}: ${message}`);
      }

      const changed = lastChange(d?.updateDate, d?.updateDateIncludingText);
      if (changed && changed < held(id)) {
        // From a server that is behind. It would put back what changed since.
        logger.debug(`Detail for ${id} not used: older than what is here`);
      } else {
        if (d) {
          title = d.title?.trim() || title;
          introducedAt = d.introducedDate ?? null;
          policyArea = d.policyArea?.name?.trim() || null;
          sponsor = d.sponsors?.[0] || null;
          stats.detailed++;
        }

        // Optional sub-fetches. The daily ETL keeps these on; the historical bill
        // backfill can disable them so bill visibility is not blocked by much larger
        // routing/cosponsor call volume.
        //
        // The bill is whole with its own fields and with both lists. An answer that is older than the list says comes
        // from a server that is behind, and what it lacks can be new.
        let whole = includeCommittees && includeCosponsors && changed > 0 && !(changed < listedDay) && isWholeBill(d);
        const listOf = async <T extends CommitteeItem | CosponsorItem>(name: 'committees' | 'cosponsors', rowsOf: (page: BillPartResponse) => T[] | undefined, isWhole: (row: T) => boolean): Promise<BillList<T> | null> => {
          try {
            const list = await fetchList(`/bill/${congressNum}/${typeLower}/${number}/${name}`, rowsOf, isWhole, d?.[name]);
            whole &&= list.whole;
            return list;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            logger.debug(`${name} fetch failed for ${id}: ${message}`);
            whole = false;
            return null;
          }
        };
        if (includeCommittees) billCommittees = await listOf('committees', (page) => page.committees, isWholeCommittee);
        if (includeCosponsors) billCosponsors = await listOf('cosponsors', (page) => page.cosponsors, isWholeCosponsor);

        // Without the details, the day on the list says how new the rest is.
        const date = changed || listedDay;
        if (date && (d || billCommittees || billCosponsors)) dates.set(id, whole && date < today ? date : partOf(date));
      }
    }

    // Fallbacks if detail was skipped or returned nothing useful. The list has
    // introducedDate by now. Without it the date stays unknown (null):
    // latestAction.actionDate and updateDate are not introduction dates. The
    // loader keeps whatever date is already stored (see mergeBillRow in load.ts).
    const latestActionText = listItem.latestAction?.text ?? null;
    if (!title) title = `${typeLower.toUpperCase()} ${number}`;
    if (!introducedAt) introducedAt = listItem.introducedDate ?? null;

    bills.push({
      id,
      title,
      introduced_at: introducedAt,
      summary: null,
      crs_summary: null,
      policy_area: policyArea,
      source_url: getBillSourceUrl(congressNum, typeLower, number),
      // Sponsor cols populated only when detail-fetch succeeded.
      sponsor_bioguide_id: sponsor?.bioguideId ?? null,
      sponsor_name:
        sponsor?.fullName ??
        (sponsor?.firstName || sponsor?.lastName
          ? `${sponsor.firstName ?? ''} ${sponsor.lastName ?? ''}`.trim()
          : null),
      sponsor_party: sponsor?.party ?? null,
      sponsor_state: sponsor?.state ?? null,
      // Stage derived from latestAction text — single source of truth via shared util.
      legislative_stage: deriveLegislativeStage(latestActionText),
    });
    stats.emitted++;

    // A list in a form we do not know costs this bill its rows for a night, not all bills their night.
    const rowsOf = <T>(name: string, read: () => T[]): T[] => {
      try {
        return read();
      } catch (err) {
        if (stats.errors.length < 20) stats.errors.push(`${name} ${id}: ${err instanceof Error ? err.message : String(err)}`);
        if (dates.has(id)) dates.set(id, partOf(dates.get(id)!));
        return [];
      }
    };
    for (const routing of rowsOf('committees', () => committeeRoutings(id, billCommittees?.rows ?? []))) {
      const { committee_code, subcommittee_code } = routing;
      // Glossary lookup: if missing, log to unknown_committee_codes for quarterly review.
      if (!lookupCommittee(subcommittee_code ?? committee_code)) {
        unknownCommitteeCodes.set(`${committee_code}:${subcommittee_code ?? ''}`, { committee_code, subcommittee_code });
      }
      routings.push(routing);
      stats.routingsEmitted++;
    }
    const billRows = rowsOf('cosponsors', () => cosponsorRows(id, billCosponsors?.rows ?? [], billCosponsors?.whole));
    cosponsors.push(...billRows);
    stats.cosponsorsEmitted += billRows.length;
  }

  if (skippedForBudget > 0) {
    logger.warn(
      `Detail-call budget hit: ${skippedForBudget} bills wait for the next night`
    );
  }
  if (skippedForTime > 0) {
    logger.warn(
      `Time limit reached: ${skippedForTime} bills wait for the next night`
    );
  }

  logger.info(
    `Introduced-bills phase complete: ${stats.emitted} bills, ${stats.routingsEmitted} routings, ${stats.cosponsorsEmitted} cosponsors (${stats.detailed} detailed; ${stats.unchanged} not asked for, because nothing changed since they were read)`
  );
  if (unknownCommitteeCodes.size > 0) {
    logger.warn(
      `Encountered ${unknownCommitteeCodes.size} unknown committee codes — will be logged to unknown_committee_codes for quarterly review`
    );
  }

  return {
    bills,
    routings,
    cosponsors,
    unknownCommitteeCodes: Array.from(unknownCommitteeCodes.values()),
    dates,
    stats,
  };
}

// =============================================================================
// HELPERS
// =============================================================================

function getDateTimeRange(daysBack: number): {
  fromDateTime: string;
  toDateTime: string;
} {
  const now = new Date();
  const from = new Date(now);
  from.setUTCDate(from.getUTCDate() - daysBack);

  return {
    fromDateTime: toCongressDateTime(from),
    toDateTime: toCongressDateTime(now),
  };
}

function toCongressDateTime(date: Date): string {
  // Congress.gov expects "YYYY-MM-DDTHH:mm:ssZ" without milliseconds.
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
