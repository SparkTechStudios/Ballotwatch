/**
 * Introduced Bills Extractor
 *
 * Brings what Congress's bulk files do not have yet (billFacts.ts): above all
 * the bills of the last day, straight from Congress.gov's bill-list endpoint and
 * independent of roll-call votes. This lets the app surface bills like
 * "Artificial Intelligence Data Center Moratorium Act" the moment they're
 * introduced — before any vote.
 *
 * Pipeline:
 *   1. For each bill type (hr, s, hres, sres, hjres, sjres, hconres, sconres):
 *      list /bill/{congress}/{type} filtered by updateDate window, paginated.
 *   2. Pass over a bill the files hold as of the same day. When the file is
 *      older, the list has the newest title and stage, and the rest comes with
 *      the next file. For a bill the files lack, fetch
 *      /bill/{congress}/{type}/{number} to get true introducedDate, full title,
 *      sponsor and policyArea, then its committees and cosponsors.
 *   3. Emit Bill[] in the same shape transform.ts produces, so the existing
 *      loader (with its summary/crs_summary/policy_area preservation) handles
 *      upserts unchanged.
 *
 * Without the files (the first days of a Congress, or a night they could not be
 * read) every bill in the window is one the files lack.
 *
 * Failure mode: best-effort. Detail fetch errors fall back to list data and
 * are logged but not fatal — the vote pipeline must not regress if this fails.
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

// The bulk files are made several times a day, so what is older is in them. Three
// days leave room for a night without a run.
const DAYS_BACK = 3;

// Hard safety caps. The Congress.gov updateDate window can resurface thousands
// of older bills if anything procedural touches them, so we cap both the list
// pagination and the per-run detail-call budget.
const LIST_PAGE_SIZE = 250;
const MAX_LIST_PAGES_PER_TYPE = 20;   // up to 5,000 bills per type per run
const MAX_DETAIL_CALLS = 1000;        // ~3.5 min at the 200 ms global rate limit

// =============================================================================
// API RESPONSE SHAPES (subset of Congress.gov fields we actually use)
// =============================================================================

interface BillListItem {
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

interface BillListResponse {
  bills?: BillListItem[];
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
  stats: {
    listed: number;
    unique: number;
    inFiles: number;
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
  /** The day each bill was last updated in the bulk files, by its id (syncBillFacts). */
  inFiles?: ReadonlyMap<string, string>;
  /**
   * Number of days to include in the updateDate window. Use null for a full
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

export async function extractIntroducedBills(
  config: ETLConfig,
  options: ExtractIntroducedBillsOptions = {}
): Promise<IntroducedBillsResult> {
  const stats = {
    listed: 0,
    unique: 0,
    inFiles: 0,
    detailed: 0,
    emitted: 0,
    routingsEmitted: 0,
    cosponsorsEmitted: 0,
    errors: [] as string[],
  };
  const routings: BillCommitteeRouting[] = [];
  const cosponsors: BillCosponsor[] = [];
  const unknownCommitteeCodes = new Map<string, { committee_code: string; subcommittee_code: string | null }>();

  const congress = options.congress ?? getCurrentCongress();
  const billTypes = options.billTypes ?? BILL_TYPES;
  const daysBack = options.daysBack === undefined ? DAYS_BACK : options.daysBack;
  const maxListPagesPerType = options.maxListPagesPerType ?? MAX_LIST_PAGES_PER_TYPE;
  const maxDetailCalls = options.maxDetailCalls ?? MAX_DETAIL_CALLS;
  const includeCommittees = options.includeCommittees ?? true;
  const includeCosponsors = options.includeCosponsors ?? true;
  const deadline = options.deadline ?? Number.POSITIVE_INFINITY;
  const outOfTime = () => Date.now() >= deadline;
  // retry() normally tries every error three times; past the deadline a
  // failed request is not tried again, so one request at most runs over.
  const retryInTime = () => !outOfTime();
  /** A whole list of one bill. Congress.gov gives 20 rows unless asked for more, and never more than 250. */
  const fetchAll = async <T>(endpoint: string, rowsOf: (page: any) => T[] | undefined): Promise<T[]> => {
    const all: T[] = [];
    for (;;) {
      const page = await retry(() =>
        fetchCongressApi(endpoint, config.congressApiKey, { limit: LIST_PAGE_SIZE, offset: all.length }),
        3, 1000, retryInTime
      );
      const rows = rowsOf(page) ?? [];
      all.push(...rows);
      if (rows.length < LIST_PAGE_SIZE) return all;
    }
  };
  let listingCutShort = false;
  const dateRange = daysBack == null ? null : getDateTimeRange(daysBack);

  logger.info(
    dateRange
      ? `Extracting introduced bills: congress=${congress}, window=${dateRange.fromDateTime} → ${dateRange.toDateTime}`
      : `Extracting introduced bills: congress=${congress}, full Congress listing`
  );

  // -------- Phase 1: list bills per type --------
  const candidates = new Map<string, BillListItem>();

  for (const type of billTypes) {
    if (listingCutShort) break;
    let offset = 0;
    for (let page = 0; page < maxListPagesPerType; page++) {
      if (outOfTime()) {
        listingCutShort = true;
        stats.errors.push(`list ${type} page ${page}: stopped at the time limit`);
        logger.warn(`Time limit reached while listing ${type} at offset ${offset}; listing stopped`);
        break;
      }
      const params: Record<string, string | number> = {
        // A real space. Congress.gov ignores "updateDate+desc" without an error.
        sort: 'updateDate desc',
        limit: LIST_PAGE_SIZE,
        offset,
      };
      if (dateRange) {
        params.fromDateTime = dateRange.fromDateTime;
        params.toDateTime = dateRange.toDateTime;
      }

      let response: BillListResponse;
      try {
        response = await retry(() =>
          fetchCongressApi<BillListResponse>(
            `/bill/${congress}/${type}`,
            config.congressApiKey,
            params
          ),
          3, 1000, retryInTime
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        stats.errors.push(`list ${type} page ${page}: ${message}`);
        logger.warn(`List failed for ${type} at offset ${offset}: ${message}`);
        break;
      }

      const bills = response.bills ?? [];
      if (bills.length === 0) break;

      stats.listed += bills.length;
      for (const b of bills) {
        if (b.type == null || b.number == null || b.congress == null) continue;
        const id = generateBillId(b.congress, b.type, b.number);
        if (!candidates.has(id)) candidates.set(id, b);
      }

      if (bills.length < LIST_PAGE_SIZE) break;
      offset += LIST_PAGE_SIZE;
    }
  }

  stats.unique = candidates.size;
  logger.info(
    `Listed ${stats.listed} bill rows, ${stats.unique} unique across ${billTypes.length} types`
  );

  // -------- Phase 2: per-bill detail fetch for true introducedDate + policyArea --------
  const bills: Bill[] = [];
  let detailBudget = maxDetailCalls;
  let skippedForBudget = 0;
  let skippedForTime = 0;

  for (const [id, listItem] of candidates) {
    const fileFrom = options.inFiles?.get(id);
    if (fileFrom && fileFrom >= (listItem.updateDate ?? '').slice(0, 10)) {
      stats.inFiles++;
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
    if (fileFrom) {
      // The list says enough, see above.
    } else if (detailBudget > 0 && timeLeft) {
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

      // Optional sub-fetches. The daily ETL keeps these on; the historical
      // bill backfill can disable them so bill visibility is not blocked by
      // much larger routing/cosponsor call volume.
      if (includeCommittees && (!d || d.committees) && !outOfTime()) {
        try {
          billCommittees = await fetchAll(
            `/bill/${congressNum}/${typeLower}/${number}/committees`,
            (page: BillCommitteesResponse) => page.committees
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.debug(`Committees fetch failed for ${id}: ${message}`);
        }
      }

      if (includeCosponsors && (!d || d.cosponsors) && !outOfTime()) {
        try {
          billCosponsors = await fetchAll(
            `/bill/${congressNum}/${typeLower}/${number}/cosponsors`,
            (page: BillCosponsorsResponse) => page.cosponsors
          );
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          logger.debug(`Cosponsors fetch failed for ${id}: ${message}`);
        }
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
      routings.push(routing);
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
    `Introduced-bills phase complete: ${stats.emitted} bills, ${stats.routingsEmitted} routings, ${stats.cosponsorsEmitted} cosponsors (${stats.detailed} detailed, ${stats.inFiles} passed over because the bulk files hold them)`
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
  from.setDate(from.getDate() - daysBack);

  return {
    fromDateTime: toCongressDateTime(from),
    toDateTime: toCongressDateTime(now),
  };
}

function toCongressDateTime(date: Date): string {
  // Congress.gov expects "YYYY-MM-DDTHH:mm:ssZ" without milliseconds.
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
