/**
 * Extract Module - Congress.gov API Data Fetching
 *
 * Fetches roll call votes from the House and Senate using the official
 * Congress.gov API v3. This module is the ONLY source of truth for vote data.
 *
 * API Documentation: https://api.congress.gov/
 *
 * Key Endpoints (updated format as of 2025):
 * - GET /v3/house-vote/{congress} - List House roll call votes
 * - GET /v3/senate-vote/{congress} - List Senate roll call votes
 * - GET /v3/house-vote/{congress}/{session}/{rollNumber} - House vote details
 * - GET /v3/senate-vote/{congress}/{session}/{rollNumber} - Senate vote details
 * - GET /v3/house-vote/{congress}/{session}/{rollNumber}/members - Member positions
 * - GET /v3/senate-vote/{congress}/{session}/{rollNumber}/members - Member positions
 * - GET /v3/member - Member information
 * - GET /v3/bill/{congress}/{type}/{number} - Bill details
 */

import { getCurrentCongress } from '../shared/congressCalendar.js';
import type {
  ExtractedVoteData,
  CongressVoteDetail,
  CongressMemberVote,
  CongressBill,
  ETLConfig,
} from './types.js';

import {
  fetchCongressApi,
  formatRollCallId,
  getDateRange,
  logger,
  retry,
  sleep,
} from './utils.js';
import { normalizeStateCode } from './stateCodes.js';
import { answerWord, fetchClerkXml, parseClerkBallot } from './clerkBallot.js';
// @ts-ignore -- untyped JS module
import { isNamedBallot } from '../shared/namedBallot.js';

/** What the vote fetch left for the next run because of its time limit. */
export interface VoteExtractReport {
  /** Roll calls in the window that were not fetched before the deadline. */
  skippedForTime: number;
  /** Each chamber and Congress the deadline cut short, e.g. "House 119". */
  cutShort: string[];
  /** Roll calls that could not be read, with the reason. */
  failed?: string[];
  /**
   * How every listed roll call ended, in the chamber's own word, by roll-call
   * id. The lists cover the whole Congress, also outside the window.
   */
  officialResults?: Map<string, string>;
}

/**
 * Share of the time left that the House may use. The Senate, read from
 * senate.gov rather than Congress.gov, always gets the rest: seven House roll
 * calls that time out three times each would otherwise use the whole budget
 * and skip a healthy Senate feed.
 */
export const HOUSE_SHARE_OF_VOTES_BUDGET = 0.6;

/** One senate.gov request, headers and body. */
export const SENATE_REQUEST_TIMEOUT_MS = 60_000;

class TimeLimitReached extends Error {}

/** No request starts after the deadline. */
function stopAt(deadline: number, what: string): void {
  if (Date.now() >= deadline) throw new TimeLimitReached(`${what}: stopped at the time limit`);
}

/** A failed request is retried only while there is time left. */
const retryBefore = (deadline: number) => () => Date.now() < deadline;

/** A request that ran out of time: our deadline, or a request timeout. */
function isTimeUp(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return error instanceof TimeLimitReached || name === 'TimeoutError' || name === 'AbortError';
}

function noteCutShort(report: VoteExtractReport, label: string, skipped: number): void {
  report.skippedForTime += skipped;
  if (!report.cutShort.includes(label)) report.cutShort.push(label);
}

// =============================================================================
// API RESPONSE INTERFACES (Internal to this module)
// =============================================================================

// New API response shapes (as of 2025)
interface HouseVoteListItem {
  congress: number;
  rollCallNumber: number;
  sessionNumber: number;
  startDate: string;
  updateDate: string;
  result: string;
  voteType: string;
  voteQuestion?: string;
  legislationType?: string;
  legislationNumber?: string;
  legislationUrl?: string;
  url: string;
}

interface SenateVoteListItem {
  congress: number;
  rollCallNumber: number;
  sessionNumber: number;
  voteDate: string;
  updateDate: string;
  result: string;
  voteType: string;
  question?: string;
  issue?: string;
  url: string;
}

interface HouseVoteDetailResponse {
  houseRollCallVote: {
    congress: number;
    rollCallNumber: number;
    sessionNumber: number;
    startDate: string;
    updateDate: string;
    result: string;
    voteType: string;
    voteQuestion?: string;
    legislationType?: string;
    legislationNumber?: string;
    legislationUrl?: string;
    votePartyTotal?: Array<{
      yeaTotal: number;
      nayTotal: number;
      presentTotal: number;
      notVotingTotal: number;
      voteParty: string;
      party: { name: string; type: string };
    }>;
  };
}

interface SenateVoteDetailResponse {
  senateRollCallVote: {
    congress: number;
    rollCallNumber: number;
    sessionNumber: number;
    voteDate: string;
    updateDate: string;
    result: string;
    voteType: string;
    question?: string;
    issue?: string;
    votePartyTotal?: Array<{
      yeaTotal: number;
      nayTotal: number;
      presentTotal: number;
      notVotingTotal: number;
      voteParty: string;
    }>;
  };
}

interface HouseMemberVotesResponse {
  houseRollCallVoteMemberVotes: {
    congress: number;
    rollCallNumber: number;
    sessionNumber: number;
    results: Array<{
      bioguideID: string;
      firstName: string;
      lastName: string;
      voteCast: string;
      voteParty: string;
      voteState: string;
    }>;
  };
  pagination?: { count: number; next?: string };
}

interface SenateMemberVotesResponse {
  senateRollCallVoteMemberVotes: {
    congress: number;
    rollCallNumber: number;
    sessionNumber: number;
    results: Array<{
      bioguideID: string;
      firstName: string;
      lastName: string;
      voteCast: string;
      voteParty: string;
      voteState: string;
    }>;
  };
  pagination?: { count: number; next?: string };
}

// Legacy interfaces kept for backward compatibility with types.ts
interface VoteListResponse {
  votes: Array<{
    congress: number;
    chamber: string;
    number: number;
    date: string;
    updateDate: string;
    url: string;
  }>;
  pagination?: {
    count: number;
    next?: string;
  };
}

interface VotePositionsResponse {
  positions: Array<{
    member: {
      bioguideId: string;
      name: string;
      party: string;
      state: string;
      district?: number;
    };
    votePosition: string;
  }>;
  pagination?: {
    count: number;
    next?: string;
  };
}

interface MemberListResponse {
  members: Array<{
    bioguideId: string;
    name: string;
    partyName: string;
    state: string;
    district?: number;
    depiction?: {
      imageUrl?: string;
    };
    terms?: {
      item?: Array<{
        chamber: string;
        startYear: number;
        endYear?: number;
      }>;
    };
    url: string;
  }>;
  pagination?: {
    count: number;
    next?: string;
  };
}

// =============================================================================
// MAIN EXTRACT FUNCTIONS
// =============================================================================

/**
 * Extracts recent roll call votes from both House and Senate.
 *
 * This is the main entry point for the extract phase.
 */
export async function extractRecentVotes(
  config: ETLConfig,
  now = new Date(),
  /**
   * No new roll call is fetched after this time (ms since epoch); the votes
   * already fetched are returned. The daily job sets it so a failing
   * Congress.gov cannot keep the votes it has from being written.
   */
  deadline: number = Number.POSITIVE_INFINITY,
  /** Filled with what the deadline left for the next run. */
  report: VoteExtractReport = { skippedForTime: 0, cutShort: [] },
): Promise<ExtractedVoteData[]> {
  const { fromDate, toDate } = getDateRange(config.daysBack, now);
  logger.info(`Extracting votes from ${fromDate} to ${toDate}`);

  const extractedVotes: ExtractedVoteData[] = [];
  const current = getCurrentCongress(now);
  const earliest = getCurrentCongress(new Date(fromDate));
  const begin = Date.now();
  const houseDeadline = Number.isFinite(deadline)
    ? begin + (deadline - begin) * HOUSE_SHARE_OF_VOTES_BUDGET
    : deadline;

  // Fetch both Congresses when the lookback crosses the turnover, starting
  // with the newest so the per-run vote cap still prioritizes recent votes.
  for (let congress = current; congress >= earliest; congress--) {
    extractedVotes.push(...await extractChamberVotes(config, 'house', congress, fromDate, toDate, houseDeadline, report));
    extractedVotes.push(...await extractChamberVotes(config, 'senate', congress, fromDate, toDate, deadline, report));
    if (extractedVotes.length >= config.maxVotesPerRun) break;
  }

  // Respect max votes limit
  if (extractedVotes.length > config.maxVotesPerRun) {
    logger.warn(
      `Extracted ${extractedVotes.length} votes, limiting to ${config.maxVotesPerRun}`
    );
    return extractedVotes.slice(0, config.maxVotesPerRun);
  }

  logger.info(`Total votes extracted: ${extractedVotes.length}`);
  return extractedVotes;
}

/**
 * Extracts votes for a specific chamber (House or Senate).
 * House: uses Congress.gov API /house-vote/{congress}
 * Senate: uses senate.gov XML feeds (Congress.gov API lacks Senate vote endpoints)
 */
async function extractChamberVotes(
  config: ETLConfig,
  chamber: 'house' | 'senate',
  congress: number,
  fromDate: string,
  toDate: string,
  deadline: number = Number.POSITIVE_INFINITY,
  report: VoteExtractReport = { skippedForTime: 0, cutShort: [] }
): Promise<ExtractedVoteData[]> {
  const extractedVotes: ExtractedVoteData[] = [];
  const label = `${chamber === 'house' ? 'House' : 'Senate'} ${congress}`;

  try {
    if (chamber === 'senate') {
      return await extractSenateVotesFromXML(config, congress, fromDate, toDate, deadline, report);
    }

    const voteList = await fetchVoteList(config.congressApiKey, chamber, congress, deadline);

    logger.info(`Found ${voteList.length} ${chamber} votes for congress ${congress}`);
    for (const { session, number, result } of voteList) {
      if (result) report.officialResults?.set(formatRollCallId(chamber, congress, session, number), result);
    }

    // Filter votes within our date range
    const filteredVotes = voteList.filter((vote) => {
      const voteDate = vote.date.split('T')[0];
      return voteDate >= fromDate && voteDate <= toDate;
    });

    logger.info(
      `${filteredVotes.length} ${chamber} votes within date range ${fromDate} to ${toDate}`
    );

    // Fetch details for each vote
    for (const [index, vote] of filteredVotes.entries()) {
      if (Date.now() >= deadline) {
        const left = filteredVotes.length - index;
        noteCutShort(report, label, left);
        logger.warn(`Time limit reached: keeping ${extractedVotes.length} ${chamber} votes; ${left} wait for the next run`);
        break;
      }
      try {
        const voteData = await extractSingleVote(
          config.congressApiKey,
          chamber,
          congress,
          vote.session,
          vote.number,
          deadline
        );

        if (voteData) {
          extractedVotes.push(voteData);
          logger.debug(
            `Extracted ${chamber} vote #${vote.number}: ${voteData.vote.question}`
          );
        }

        await sleep(100);
      } catch (error) {
        if (error instanceof TimeLimitReached) {
          // A roll call cut off halfway is dropped whole, never loaded partial.
          const left = filteredVotes.length - index;
          noteCutShort(report, label, left);
          logger.warn(`Time limit reached during ${chamber} vote #${vote.number}: keeping ${extractedVotes.length}; ${left} wait for the next run`);
          break;
        }
        if (isTimeUp(error)) {
          // Timed out on every attempt: missing, so the run is not complete.
          noteCutShort(report, label, 1);
          logger.warn(`${chamber} vote #${vote.number} timed out; it waits for the next run`);
          continue;
        }
        (report.failed ??= []).push(`${formatRollCallId(chamber, congress, vote.session, vote.number)} could not be read: ${error instanceof Error ? error.message : String(error)}. The next run tries again.`);
        logger.error(`Failed to extract ${chamber} vote #${vote.number}`, error);
      }
    }
  } catch (error) {
    if (isTimeUp(error)) {
      noteCutShort(report, label, 0);
      logger.warn(`Time ran out before the ${chamber} vote list was read`);
    } else {
      // Congress.gov has no list yet in the first days of a Congress.
      if (!/: 404\b/.test(String(error))) (report.failed ??= []).push(`${label}: the list of votes could not be read: ${error instanceof Error ? error.message : String(error)}. The next run tries again.`);
      logger.error(`Failed to extract ${chamber} votes`, error);
    }
  }

  return extractedVotes;
}

/** One senator who held a given surname+state seat, with their Senate term. */
export type SenatorCandidate = {
  bioguideId: string;
  firstName: string;
  startYear: number | null;
  endYear: number | null;
};

/** Congress 1 began in 1789; every Congress spans two calendar years. */
export function congressSessionYear(congress: number, session: 1 | 2): number {
  if (!Number.isInteger(congress) || congress < 1) {
    throw new RangeError('congress must be a positive integer');
  }
  if (session !== 1 && session !== 2) {
    throw new RangeError('session must be 1 or 2');
  }
  return 1789 + (congress - 1) * 2 + (session - 1);
}

/** Lowercase + strip accents, so "Luján" and "LUJAN" compare equal. */
function normalizeVoterName(s: string): string {
  return s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * Pick the senator who held a seat on `voteDate`.
 *
 * A surname+state key is not unique over a Congress: when a senator is
 * succeeded by someone sharing their surname, both hold "graham-sc" at
 * different times. Resolving such a key to the *current* member reassigns the
 * predecessor's whole voting record to their successor — measured on
 * 2026-08-06 as 823 of Darline Graham's 879 rows actually belonging to Lindsey
 * Graham, which also pushed 327 roll calls to 101 voters in a 100-seat chamber
 * and made their tallies fail the sanity check and disappear from the UI.
 *
 * Returns '' when the seat is unknown or genuinely ambiguous. An empty
 * bioguideId drops the position downstream, which is the right outcome: a vote
 * attributed to the wrong senator is worse than one we admit we can't place.
 */
export function resolveSenator(
  candidates: SenatorCandidate[] | undefined,
  firstName: string,
  voteDate: string
): string {
  if (!candidates || candidates.length === 0) return '';
  if (candidates.length === 1) return candidates[0].bioguideId;

  // First name settles nearly every real succession (Lindsey vs Darline).
  const byFirstName = candidates.filter((c) => c.firstName && c.firstName === firstName);
  if (byFirstName.length === 1) return byFirstName[0].bioguideId;

  // Otherwise fall back to whoever's term covers the vote. Term years are
  // inclusive of the start and exclusive of the end: a senator whose term ends
  // in 2026 stops voting partway through that year, so a same-year tie is left
  // to the first-name check above rather than guessed here.
  const year = Number((voteDate || '').slice(0, 4));
  if (Number.isFinite(year) && year > 0) {
    const serving = (byFirstName.length > 1 ? byFirstName : candidates).filter(
      (c) =>
        (c.startYear === null || c.startYear <= year) &&
        (c.endYear === null || year <= c.endYear)
    );
    if (serving.length === 1) return serving[0].bioguideId;
  }

  return '';
}

/**
 * Extract Senate votes from senate.gov XML feeds.
 * Congress.gov API doesn't have a /senate-vote endpoint,
 * so we use the official senate.gov roll call XML instead.
 */
async function extractSenateVotesFromXML(
  config: ETLConfig,
  congress: number,
  fromDate: string,
  toDate: string,
  deadline: number = Number.POSITIVE_INFINITY,
  report: VoteExtractReport = { skippedForTime: 0, cutShort: [] }
): Promise<ExtractedVoteData[]> {
  const extractedVotes: ExtractedVoteData[] = [];
  const label = `Senate ${congress}`;
  if (Date.now() >= deadline) {
    noteCutShort(report, label, 0);
    logger.warn('Time limit reached before the Senate votes were read');
    return extractedVotes;
  }

  // Congress.gov caps /member at 250 per page; ~537 members means 3 pages.
  // MEMBER_FETCH_MAX is a runaway guard, not an expected bound.
  const MEMBER_PAGE_SIZE = 250;
  const MEMBER_FETCH_MAX = 2000;
  const MIN_EXPECTED_SENATORS = 90;

  // Each key holds EVERY senator who served that surname+state seat during the
  // Congress, not just the current one; `resolveSenator` picks between them by
  // first name and term window. See that function for why.
  const senatorBioguideMap = new Map<string, SenatorCandidate[]>();
  try {
    logger.info('Building senator bioguideId lookup from Congress.gov...');
    // /member returns ~537 current members across several pages, and it is NOT
    // ordered by chamber — as of July 2026 the first 250 records are all House,
    // so the old single-page fetch built an EMPTY senator map and every Senate
    // member position was silently dropped for want of a bioguideId. Page
    // through the whole list.
    const members: any[] = [];
    for (let offset = 0; offset < MEMBER_FETCH_MAX; offset += MEMBER_PAGE_SIZE) {
      stopAt(deadline, 'senator lookup');
      const page = await retry(() =>
        // NOT currentMember=true. A senator who left mid-Congress still cast
        // every vote up to their last day; excluding them is what forced their
        // record onto whoever holds the seat now.
        fetchCongressApi<any>(`/member/congress/${congress}`, config.congressApiKey, {
          limit: MEMBER_PAGE_SIZE,
          offset,
        }),
        3, 1000, retryBefore(deadline)
      );
      const batch = page.members || [];
      members.push(...batch);
      if (batch.length < MEMBER_PAGE_SIZE) break;
    }
    logger.info(`Fetched ${members.length} members of the ${congress}th Congress across all pages`);

    const normalizeName = (s: string) =>
      s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // Luján -> lujan

    for (const m of members) {
      const terms = m.terms?.item || [];
      // Take the senate term specifically, not merely the last one: members who
      // moved from the House to the Senate carry both.
      const senateTerm = [...terms].reverse()
        .find((t: any) => t?.chamber?.toLowerCase().includes('senate'));
      if (!senateTerm) continue;

      // Congress.gov renders list names as "Graham, Lindsey".
      const [rawLast, rawFirst = ''] = String(m.name || '').split(',');
      const lastName = normalizeName(rawLast);
      const firstName = normalizeName(rawFirst).split(/\s+/)[0] || '';
      const stateAbbr = normalizeStateCode(m.state);
      if (!lastName || !stateAbbr) continue;

      const key = `${lastName}-${stateAbbr.toLowerCase()}`;
      const seat = senatorBioguideMap.get(key) || [];
      if (!seat.some((c) => c.bioguideId === m.bioguideId)) {
        seat.push({
          bioguideId: m.bioguideId,
          firstName,
          startYear: senateTerm.startYear ?? null,
          endYear: senateTerm.endYear ?? null,
        });
      }
      senatorBioguideMap.set(key, seat);
    }

    // A shared surname within one seat is legitimate, not an error -- but a
    // misresolution there is exactly the silent failure this replaced, so name
    // the ambiguous seats in the log where they can be checked.
    const sharedSurnameSeats = [...senatorBioguideMap.entries()].filter(([, v]) => v.length > 1);
    if (sharedSurnameSeats.length > 0) {
      logger.info(
        'Seats with more than one senator sharing a surname (resolved by term window): ' +
        sharedSurnameSeats
          .map(([k, v]) => `${k} [${v.map((c) => `${c.firstName}:${c.bioguideId}`).join(', ')}]`)
          .join('; ')
      );
    }

    logger.info(`Built lookup for ${senatorBioguideMap.size} senate seats`);
    // A short map means /member changed shape or ordering again. Say so loudly:
    // this failure is otherwise silent (Senate roll calls still land, they just
    // arrive with zero member positions), which is how it went unnoticed.
    if (senatorBioguideMap.size < MIN_EXPECTED_SENATORS) {
      logger.error(
        `Senator lookup resolved only ${senatorBioguideMap.size} senators (expected ~100). ` +
        'Senate member positions will be dropped — check the /member response shape.'
      );
    }
  } catch (error) {
    // Without the lookup, Senate positions cannot be attributed. A lookup
    // that ran out of time leaves the run incomplete, so the next one redoes it.
    if (isTimeUp(error)) noteCutShort(report, label, 0);
    logger.error('Failed to build senator lookup, Senate votes will have missing bioguideIds', error);
  }

  // Check both sessions (1 = odd year, 2 = even year)
  for (const session of [1, 2]) {
    if (Date.now() >= deadline) {
      noteCutShort(report, label, 0);
      logger.warn(`Time limit reached before Senate session ${session} was read`);
      break;
    }
    try {
      const listUrl = `https://www.senate.gov/legislative/LIS/roll_call_lists/vote_menu_${congress}_${session}.xml`;
      logger.info(`Fetching Senate vote list: ${listUrl}`);

      const listResponse = await fetch(listUrl, { signal: AbortSignal.timeout(SENATE_REQUEST_TIMEOUT_MS) });
      if (!listResponse.ok) {
        logger.warn(`Senate session ${session} vote list returned ${listResponse.status}`);
        continue;
      }
      const listXml = await listResponse.text();

      // Parse vote entries from the list XML.
      //
      // Take each <vote> block first, then read its fields independently. The
      // previous single regex demanded one exact element sequence ending in
      // <title>, so any entry that ordered its children differently or omitted
      // <title> never matched — and because a non-match produces nothing at
      // all, those votes were dropped with no error and no log line. Measured
      // against the live feed on 2026-07-25 that silently lost 122 of 659
      // session-1 votes and 50 of 209 in session 2.
      const field = (block: string, tag: string) =>
        (new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(block)?.[1] || '').trim();

      // For a session without a vote yet, senate.gov answers with the newest
      // list it has. Read as this session's, last January's votes would be
      // this January's.
      if (field(listXml, 'congress') !== String(congress) || field(listXml, 'session') !== String(session)) {
        logger.info(`Senate session ${session} of congress ${congress} has no list yet`);
        continue;
      }

      const entries: Array<{ number: string; date: string; issue: string; question: string; result: string; title: string }> = [];
      const blockRegex = /<vote>([\s\S]*?)<\/vote>/g;
      let block;
      let unparsable = 0;
      while ((block = blockRegex.exec(listXml)) !== null) {
        const body = block[1];
        const number = field(body, 'vote_number');
        const date = field(body, 'vote_date');
        // A vote we cannot number or date is genuinely unusable; everything
        // else is optional context.
        if (!number || !date) { unparsable++; continue; }
        entries.push({
          number,
          date,
          issue: field(body, 'issue'),
          question: field(body, 'question'),
          result: field(body, 'result'),
          title: field(body, 'title'),
        });
        const { result } = entries[entries.length - 1];
        if (result) report.officialResults?.set(formatRollCallId('senate', congress, session, Number(number)), result);
      }

      const blockCount = (listXml.match(/<vote>/g) || []).length;
      logger.info(`Found ${entries.length} Senate votes in session ${session} (of ${blockCount} entries in the feed)`);
      if (unparsable > 0) {
        logger.warn(`Session ${session}: ${unparsable} vote entries lacked a number or date and were skipped`);
      }

      // Filter by date range - senate dates are like "26-Mar" so we need the year from the session
      const sessionYear = congressSessionYear(congress, session as 1 | 2);
      const months: Record<string, string> = {
        'Jan': '01', 'Feb': '02', 'Mar': '03', 'Apr': '04', 'May': '05', 'Jun': '06',
        'Jul': '07', 'Aug': '08', 'Sep': '09', 'Oct': '10', 'Nov': '11', 'Dec': '12'
      };

      const filteredEntries = entries.filter((entry) => {
        const parts = entry.date.split('-');
        if (parts.length !== 2) return false;
        const month = months[parts[1]] || '01';
        const day = parts[0].padStart(2, '0');
        const isoDate = `${sessionYear}-${month}-${day}`;
        return isoDate >= fromDate && isoDate <= toDate;
      });

      logger.info(`${filteredEntries.length} Senate votes in date range`);

      // Fetch individual vote XMLs for member positions
      for (const [index, entry] of filteredEntries.entries()) {
        if (Date.now() >= deadline) {
          const left = filteredEntries.length - index;
          noteCutShort(report, label, left);
          logger.warn(`Time limit reached: keeping ${extractedVotes.length} Senate votes; ${left} wait for the next run`);
          break;
        }
        try {
          const voteNum = entry.number;
          const voteUrl = `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${congress}${session}/vote_${congress}_${session}_${voteNum}.xml`;
          const response = await fetch(voteUrl, { signal: AbortSignal.timeout(SENATE_REQUEST_TIMEOUT_MS) });
          if (!response.ok) continue;
          const xml = await response.text();

          // Parse vote date
          const dateMatch = xml.match(/<vote_date>([^<]+)<\/vote_date>/);
          const rawDate = dateMatch ? dateMatch[1].trim() : '';
          let voteDate = '';
          try {
            const parsed = new Date(rawDate.replace(/,\s*\d{2}:\d{2}\s*(AM|PM)/, ''));
            if (!isNaN(parsed.getTime())) {
              voteDate = parsed.toISOString().split('T')[0];
            }
          } catch (e) { /* skip */ }

          // Parse all member positions
          const memberVotes: CongressMemberVote[] = [];
          const memberRegex = /<member>\s*<member_full>[^<]*<\/member_full>\s*<last_name>([^<]+)<\/last_name>\s*<first_name>([^<]+)<\/first_name>\s*<party>([^<]+)<\/party>\s*<state>([^<]+)<\/state>\s*<vote_cast>([^<]+)<\/vote_cast>\s*<lis_member_id>([^<]+)<\/lis_member_id>/g;
          let memberMatch;
          while ((memberMatch = memberRegex.exec(xml)) !== null) {
            const voteCast = memberMatch[5].trim();
            const position = voteCast === 'Yea' ? 'Yea'
              : voteCast === 'Nay' ? 'Nay'
              : voteCast === 'Present' ? 'Present'
              : 'Not Voting';

            const lastName = memberMatch[1].trim();
            const firstName = memberMatch[2].trim();
            const state = memberMatch[4].trim();

            // Resolve the senator who actually held this seat on the vote date.
            // Surname alone is ambiguous across a succession (see the map
            // construction above), so a shared-surname seat is settled by first
            // name, then by term window.
            const lookupKey = `${normalizeVoterName(lastName)}-${state.toLowerCase()}`;
            const bioguideId = resolveSenator(
              senatorBioguideMap.get(lookupKey),
              normalizeVoterName(firstName),
              voteDate
            );

            memberVotes.push({
              member: {
                bioguideId,
                name: `${firstName} ${lastName}`,
                party: memberMatch[3].trim(),
                state,
              },
              votePosition: position,
            });
          }

          // Parse bill info from issue field (e.g., "H.R. 7147", "S. 5", "PN373")
          let bill: CongressVoteDetail['bill'] = undefined;
          const billMatch = entry.issue.match(/^(H\.?R\.?|S\.?|H\.?J\.?Res\.?|S\.?J\.?Res\.?)\s*(\d+)$/i);
          if (billMatch) {
            const type = billMatch[1].replace(/\./g, '').toLowerCase();
            bill = {
              congress,
              type,
              number: parseInt(billMatch[2], 10),
            };
          }

          const voteDetail: CongressVoteDetail = {
            congress,
            chamber: 'Senate',
            session,
            rollNumber: parseInt(voteNum, 10),
            date: voteDate,
            updateDate: voteDate,
            question: entry.question,
            description: entry.title,
            voteType: '',
            result: entry.result,
            bill,
            votes: memberVotes,
          };

          extractedVotes.push({
            vote: voteDetail,
            memberVotes,
            rawResponse: xml,
          });

          logger.debug(`Extracted senate vote #${voteNum}: ${entry.question}`);
          await sleep(200); // Be polite to senate.gov
        } catch (error) {
          if (isTimeUp(error)) noteCutShort(report, label, 1);
          logger.error(`Failed to extract senate vote #${entry.number}`, error);
        }
      }
    } catch (error) {
      if (isTimeUp(error)) noteCutShort(report, label, 0);
      logger.error(`Failed to extract senate session ${session} votes`, error);
    }
  }

  return extractedVotes;
}

/**
 * Fetches the list of roll call votes using the new API format.
 * House: /house-vote/{congress}   Senate: /senate-vote/{congress}
 */
async function fetchVoteList(
  apiKey: string,
  chamber: 'house' | 'senate',
  congress: number,
  deadline: number = Number.POSITIVE_INFINITY
): Promise<Array<{ number: number; session: number; date: string; url: string; result: string }>> {
  const allVotes: Array<{ number: number; session: number; date: string; url: string; result: string }> = [];
  let offset = 0;
  const limit = 250;
  const endpoint = chamber === 'house' ? 'house-vote' : 'senate-vote';

  while (true) {
    stopAt(deadline, `${chamber} vote list`);
    const response = await retry(() =>
      fetchCongressApi<any>(
        `/${endpoint}/${congress}`,
        apiKey,
        { offset, limit }
      ),
      3, 1000, retryBefore(deadline)
    );

    // New API uses different response keys per chamber
    const votes: any[] | undefined = response.houseRollCallVotes ?? response.senateRollCallVotes;
    if (!Array.isArray(votes)) throw new Error('an answer without a list of votes');

    if (votes.length === 0) break;

    allVotes.push(
      ...votes
        .filter((v: any) => v.congress === congress)
        .map((v: any) => ({
          number: v.rollCallNumber,
          session: v.sessionNumber,
          date: v.startDate || v.voteDate || '',
          url: v.url || '',
          result: v.result || '',
        }))
    );

    if (votes.length < limit) break;

    offset += limit;
    await sleep(100);
  }

  return allVotes;
}

/**
 * Extracts a single vote with all member positions using the new API.
 * House: /house-vote/{congress}/{session}/{rollNumber}
 * Senate: /senate-vote/{congress}/{session}/{rollNumber}
 */
async function extractSingleVote(
  apiKey: string,
  chamber: 'house' | 'senate',
  congress: number,
  session: number,
  rollNumber: number,
  deadline: number = Number.POSITIVE_INFINITY
): Promise<ExtractedVoteData | null> {
  const endpoint = chamber === 'house' ? 'house-vote' : 'senate-vote';

  // Fetch vote details
  const detailResponse = await retry(() =>
    fetchCongressApi<any>(
      `/${endpoint}/${congress}/${session}/${rollNumber}`,
      apiKey
    ),
    3, 1000, retryBefore(deadline)
  );

  const detail = detailResponse.houseRollCallVote || detailResponse.senateRollCallVote;
  if (!detail) {
    throw new Error('no details in the answer');
  }

  // Members and official record are asked for by these numbers, and the row is
  // stored under the numbers in the answer: they have to be the same.
  const id = formatRollCallId(chamber, congress, session, rollNumber);
  const got = formatRollCallId(chamber, detail.congress, detail.sessionNumber, detail.rollCallNumber);
  if (got !== id) throw new Error(`Asked for ${id}, but the answer is about ${got}`);

  // Fetch member positions from /members sub-endpoint
  const memberVotes = await fetchVotePositions(
    apiKey,
    chamber,
    congress,
    session,
    rollNumber,
    deadline
  );

  const question = detail.voteQuestion || detail.question || '';
  const byName = chamber === 'house' && isNamedBallot(question);

  // An election of the Speaker without its members goes on, so that it is
  // refused by name (whyNotStored) and the day does not count as complete.
  if (memberVotes.length === 0 && !byName) {
    logger.warn(`No member votes found for ${chamber} #${rollNumber}`);
    return null;
  }

  // Parse bill info from legislationType/legislationNumber (house) or issue (senate)
  let bill: CongressVoteDetail['bill'] = undefined;
  if (detail.legislationType && detail.legislationNumber) {
    bill = {
      congress: detail.congress,
      type: detail.legislationType.toLowerCase().replace(/\./g, ''),
      number: parseInt(detail.legislationNumber, 10),
      title: undefined,
    };
  }

  const officialAnswers = byName ? await clerkAnswers(id, deadline) : undefined;

  const voteDetail: CongressVoteDetail = {
    congress: detail.congress,
    chamber: chamber === 'house' ? 'House' : 'Senate',
    session: detail.sessionNumber,
    rollNumber: detail.rollCallNumber,
    date: detail.startDate || detail.voteDate || '',
    updateDate: detail.updateDate || '',
    question,
    ...(officialAnswers ? { officialAnswers } : {}),
    description: detail.issue || '',
    voteType: detail.voteType || '',
    result: detail.result || '',
    bill,
    votes: memberVotes,
  };

  return {
    vote: voteDetail,
    memberVotes,
    rawResponse: detailResponse,
  };
}

/**
 * What a ballot by name is checked against before it is stored (whyNotStored
 * in transform.ts): each member's answer in the House Clerk's own record.
 * Totals are not enough, because two answers that are swapped add up too, and
 * Congress.gov's were off on 5 of the 20 ballots from 2023 to 2025. Undefined
 * when the record cannot be fetched or read: then the ballot waits, because
 * rows that are stored are not corrected by a later run (load.ts).
 */
async function clerkAnswers(rollCallId: string, deadline: number): Promise<Record<string, string> | undefined> {
  try {
    stopAt(deadline, `${rollCallId} official record`);
    const xml = await retry(() => fetchClerkXml(rollCallId), 3, 1000, retryBefore(deadline));
    const { answers } = parseClerkBallot(xml, rollCallId);
    return Object.fromEntries([...answers].map(([member, answer]) => [member, answerWord(answer)]));
  } catch (error) {
    if (error instanceof TimeLimitReached) throw error;
    logger.error(`${rollCallId}: the Clerk's record cannot be used`, error);
    return undefined;
  }
}

/**
 * Fetches all member vote positions from the /members sub-endpoint.
 * House: /house-vote/{congress}/{session}/{rollNumber}/members
 * Senate: /senate-vote/{congress}/{session}/{rollNumber}/members
 */
async function fetchVotePositions(
  apiKey: string,
  chamber: 'house' | 'senate',
  congress: number,
  session: number,
  rollNumber: number,
  deadline: number = Number.POSITIVE_INFINITY
): Promise<CongressMemberVote[]> {
  const allPositions: CongressMemberVote[] = [];
  let offset = 0;
  const limit = 250;
  const endpoint = chamber === 'house' ? 'house-vote' : 'senate-vote';

  while (true) {
    stopAt(deadline, `${chamber} vote #${rollNumber} members`);
    const response = await retry(() =>
      fetchCongressApi<any>(
        `/${endpoint}/${congress}/${session}/${rollNumber}/members`,
        apiKey,
        { offset, limit }
      ),
      3, 1000, retryBefore(deadline)
    );

    const data =
      response.houseRollCallVoteMemberVotes ||
      response.senateRollCallVoteMemberVotes;

    const results: any[] = data?.results || [];

    if (results.length === 0) break;

    allPositions.push(
      ...results.map((r: any) => ({
        member: {
          bioguideId: r.bioguideID || r.bioguideId,
          name: `${r.firstName} ${r.lastName}`,
          party: r.voteParty,
          state: r.voteState,
          district: undefined,
        },
        votePosition: r.voteCast,
      }))
    );

    if (!response.pagination?.next || results.length < limit) break;

    offset += limit;
    await sleep(50);
  }

  return allPositions;
}

/**
 * Fetches detailed bill information from Congress.gov.
 */
export async function fetchBillDetails(
  apiKey: string,
  congress: number,
  type: string,
  number: number
): Promise<CongressBill | null> {
  try {
    const response = await retry(() =>
      fetchCongressApi<{ bill: CongressBill }>(
        `/bill/${congress}/${type.toLowerCase()}/${number}`,
        apiKey
      )
    );

    return response.bill || null;
  } catch (error) {
    logger.warn(`Failed to fetch bill ${congress}-${type}-${number}`, error);
    return null;
  }
}

/**
 * Fetches current members of Congress.
 * Useful for enriching politician data or backfilling missing info.
 */
export async function fetchCurrentMembers(
  apiKey: string
): Promise<MemberListResponse['members']> {
  const allMembers: MemberListResponse['members'] = [];
  let offset = 0;
  const limit = 250;

  while (true) {
    const response = await retry(() =>
      fetchCongressApi<MemberListResponse>(
        '/member',
        apiKey,
        { offset, limit, currentMember: 'true' }
      )
    );

    if (!response.members || response.members.length === 0) {
      break;
    }

    allMembers.push(...response.members);

    if (!response.pagination?.next || response.members.length < limit) {
      break;
    }

    offset += limit;
    await sleep(100);
  }

  logger.info(`Fetched ${allMembers.length} current members of Congress`);
  return allMembers;
}

// =============================================================================
// HELPER FUNCTIONS
// =============================================================================

// Note: getSessionNumber is exported from utils.ts
