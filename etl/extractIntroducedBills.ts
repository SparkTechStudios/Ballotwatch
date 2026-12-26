/**
 * Introduced Bills Extractor
 *
 * Two things from the Congress.gov API, independent of roll-call votes:
 *
 *   listBills()              Congress.gov's own list of the bills of a Congress, with
 *                            the title and the last action each has today.
 *   extractIntroducedBills() everything about the bills that Congress's bulk files
 *                            do not have yet (billFacts.ts): above all those of the
 *                            last day. This lets the app surface bills like
 *                            "Artificial Intelligence Data Center Moratorium Act" the
 *                            moment they're introduced, before any vote.
 *
 * For each bill of the list that is not in the files, it fetches
 * /bill/{congress}/{type}/{number} to get the true introducedDate, the full title,
 * sponsor and policyArea, then its committees and cosponsors. It emits Bill[] in the
 * same shape transform.ts produces, so the existing loader (with its
 * summary/crs_summary/policy_area preservation) handles upserts unchanged.
 *
 * A bill is asked for every night until all of it has been read since it last
 * changed: Congress.gov can fail for days, and in the first days of a Congress, or
 * on a night they cannot be read, there are no files.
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
import { committeeRoutings, cosponsorRows, type CommitteeItem, type CosponsorItem } from './billRows.js';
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
    policyArea?: { name?: string };
    latestAction?: { actionDate?: string; text?: string };
    sponsors?: SponsorItem[];
    // Left out when there are none.
    committees?: { count?: number; url?: string };
    cosponsors?: { count?: number; url?: string };
  };
}

interface BillCommitteesResponse {
  committees?: CommitteeItem[];
}

interface BillCosponsorsResponse {
  cosponsors?: CosponsorItem[];
}

export interface IntroducedBillsResult {
  bills: Bill[];
  routings: BillCommitteeRouting[];
  cosponsors: BillCosponsor[];
  unknownCommitteeCodes: Array<{ committee_code: string; subcommittee_code: string | null }>;
  /** When Congress last changed the record of each bill of which something was read, for rememberDates (billFacts.ts). */
  dates: Map<string, number>;
  /** Those that were read whole, after the day of that change. */
  whole: Map<string, number>;
  stats: {
    listed: number;
    inFiles: number;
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
  /** The bills the bulk files have dealt with (syncBillFacts). */
  inFiles?: ReadonlySet<string>;
  /** What is remembered of each bill's record (readDates in billFacts.ts). */
  known?: ReadonlyMap<string, number>;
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
   * starts. Listing stops, and bills not yet detailed are emitted with
   * list-only data, the same as bills past the detail-call budget. Used by the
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
    inFiles: 0,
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
  const whole = new Map<string, number>();
  const today = Date.parse(new Date().toISOString().slice(0, 10));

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
  /** A whole list of one bill, or an error. Congress.gov gives 20 rows unless asked for more, and never more than 250. */
  const fetchAll = async <T>(endpoint: string, rowsOf: (page: any) => T[] | undefined): Promise<T[]> => {
    const all: T[] = [];
    for (;;) {
      if (outOfTime()) throw new Error('stopped at the time limit');
      const page = await retry(() =>
        fetchCongressApi(endpoint, config.congressApiKey, { limit: LIST_PAGE_SIZE, offset: all.length }),
        3, 1000, retryInTime
      );
      const rows = rowsOf(page) ?? [];
      all.push(...rows);
      if (rows.length < LIST_PAGE_SIZE) return all;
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
  const missing = (id: string) => !Number.isInteger(options.known?.get(id) ?? NaN);
  const changedOn = (bill: ListedBill) => bill.updateDate ?? '9999';
  const inOrder = [...candidates].sort(([idA, a], [idB, b]) => Number(missing(idB)) - Number(missing(idA)) || changedOn(b).localeCompare(changedOn(a)));
  for (const [id, listItem] of inOrder) {
    if (options.inFiles?.has(id)) {
      stats.inFiles++;
      continue;
    }
    if (listItem.updateDate && listItem.updateDate.slice(0, 10) < changedSince) continue;
    // The list has the day of the last change, the start of it in UTC here.
    const listedDay = Date.parse(listItem.updateDate?.slice(0, 10) ?? '');
    if (!missing(id) && options.known!.get(id)! >= listedDay) {
      stats.unchanged++;
      continue;
    }
    const congressNum = listItem.congress;
    const typeLower = listItem.type.toLowerCase();
    const number = listItem.number;

    let title: string | null = listItem.title?.trim() || null;
    let introducedAt: string | null = null;
    let policyArea: string | null = null;
    let sponsor: SponsorItem | null = null;
    let billCommittees: CommitteeItem[] | null = null;
    let billCosponsors: CosponsorItem[] | null = null;

    const timeLeft = !outOfTime();
    if (detailBudget > 0 && timeLeft) {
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
        d = detail.bill;
        if (d) {
          title = d.title?.trim() || title;
          introducedAt = d.introducedDate ?? null;
          policyArea = d.policyArea?.name?.trim() || null;
          sponsor = d.sponsors?.[0] || null;
          stats.detailed++;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        // Falls back to list data; one detail failure isn't fatal.
        logger.debug(`Detail fetch failed for ${id}: ${message}`);
        if (stats.errors.length < 20) stats.errors.push(`detail ${id}: ${message}`);
      }

      // Optional sub-fetches, unless the detail says that there are none. The daily
      // ETL keeps these on; the historical bill backfill can disable them so bill
      // visibility is not blocked by much larger routing/cosponsor call volume.
      let all = Boolean(d) && includeCommittees && includeCosponsors;
      if (includeCommittees && (!d || d.committees)) {
        try {
          billCommittees = await fetchAll(
            `/bill/${congressNum}/${typeLower}/${number}/committees`,
            (page: BillCommitteesResponse) => page.committees
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.debug(`Committees fetch failed for ${id}: ${message}`);
          all = false;
        }
      }

      if (includeCosponsors && (!d || d.cosponsors)) {
        try {
          billCosponsors = await fetchAll(
            `/bill/${congressNum}/${typeLower}/${number}/cosponsors`,
            (page: BillCosponsorsResponse) => page.cosponsors
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.debug(`Cosponsors fetch failed for ${id}: ${message}`);
          all = false;
        }
      }

      // Without the details, the day on the list says how new the rest is.
      const changed = Date.parse(d?.updateDate ?? '') || listedDay;
      if (changed && (d || billCommittees || billCosponsors)) {
        dates.set(id, changed);
        // A record that changed today can change again, and the list would show the same day.
        if (all && changed < today) whole.set(id, changed);
      }
    } else if (!timeLeft) {
      skippedForTime++;
    } else {
      skippedForBudget++;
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

    for (const routing of committeeRoutings(id, billCommittees ?? [])) {
      const { committee_code, subcommittee_code } = routing;
      // Glossary lookup: if missing, log to unknown_committee_codes for quarterly review.
      if (!lookupCommittee(subcommittee_code ?? committee_code)) {
        unknownCommitteeCodes.set(`${committee_code}:${subcommittee_code ?? ''}`, { committee_code, subcommittee_code });
      }
      routings.push({ ...routing, activity_type: routing.activity_type ?? 'referred_to' });
      stats.routingsEmitted++;
    }
    const billRows = cosponsorRows(id, billCosponsors ?? []);
    cosponsors.push(...billRows);
    stats.cosponsorsEmitted += billRows.length;
  }

  if (skippedForBudget > 0) {
    logger.warn(
      `Detail-call budget hit: ${skippedForBudget} bills emitted with list-only data (CRS phase will backfill)`
    );
  }
  if (skippedForTime > 0) {
    logger.warn(
      `Time limit reached: ${skippedForTime} bills emitted with list-only data (CRS phase will backfill)`
    );
  }

  logger.info(
    `Introduced-bills phase complete: ${stats.emitted} bills, ${stats.routingsEmitted} routings, ${stats.cosponsorsEmitted} cosponsors (${stats.detailed} detailed, ${stats.inFiles} passed over because the bulk files hold them, ${stats.unchanged} because nothing changed since they were read)`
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
    whole,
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
