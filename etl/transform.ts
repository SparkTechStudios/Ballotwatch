/**
 * Transform Module - Data Normalization
 *
 * Transforms raw Congress.gov API data into our Supabase schema format.
 * This module ensures:
 * - Consistent IDs (BioGuide for politicians, deterministic for bills)
 * - Normalized vote positions
 * - Proper deduplication
 * - Source URL preservation for transparency
 *
 * CRITICAL: This module NEVER invents or infers vote data.
 * All data comes directly from the extract phase.
 */

import type {
  Politician,
  Bill,
  Vote,
  RollCall,
  ExtractedVoteData,
  TransformedData,
  CongressVoteDetail,
  CongressMemberVote,
  ETLConfig,
} from './types.js';

import {
  normalizeMemberVote,
  generateBillId,
  isValidBioguideId,
  isValidStateCode,
  getCongressionalPhotoUrl,
  getBillSourceUrl,
  getVoteSourceUrl,
  getSessionNumber,
  formatRollCallId,
  logger,
} from './utils.js';
import { answerWord, type Answer } from './clerkBallot.js';
// @ts-ignore -- untyped JS module
import { sessionYear } from '../api/_lib/rollCallResult.js';
// @ts-ignore -- untyped JS module
import { isNamedBallot } from '../shared/namedBallot.js';

// =============================================================================
// MAIN TRANSFORM FUNCTION
// =============================================================================

/**
 * Transforms extracted vote data into the target schema.
 *
 * Returns Maps for politicians and bills (for deduplication) and an array of votes.
 */
export function transformVoteData(
  extractedData: ExtractedVoteData[],
  config: ETLConfig
): TransformedData {
  const politicians = new Map<string, Politician>();
  const bills = new Map<string, Bill>();
  const rollCalls = new Map<string, RollCall>();
  const votes: Vote[] = [];
  const refused: string[] = [];
  const seenVotes = new Set<string>(); // For vote deduplication

  let skippedVotes = 0;
  let processedVotes = 0;

  for (const extracted of extractedData) {
    const { vote: voteDetail, memberVotes } = extracted;

    const why = whyNotStored(voteDetail, memberVotes);
    if (why) {
      const id = transformRollCall(voteDetail, null)?.id ?? `House roll call ${voteDetail.rollNumber}`;
      refused.push(`${id} was not stored: ${why}. The next run tries again.`);
      logger.error(refused[refused.length - 1]);
      continue;
    }

    // Transform bill if present
    let billId: string | null = null;
    if (voteDetail.bill) {
      const bill = transformBill(voteDetail.bill, voteDetail.congress);
      if (bill) {
        bills.set(bill.id, bill);
        billId = bill.id;
      }
    }

    // Build the roll call record (one per vote event, not per member).
    // question + description are extracted from Congress.gov but historically
    // dropped on load; this populates the roll_calls table.
    const rollCall = transformRollCall(voteDetail, billId);
    if (rollCall) {
      // If we've seen this roll call before in the same batch, prefer the
      // version with non-null question/description.
      const existing = rollCalls.get(rollCall.id);
      if (!existing || (rollCall.question && !existing.question)) {
        rollCalls.set(rollCall.id, rollCall);
      }
    }

    // Transform each member vote
    for (const memberVote of memberVotes) {
      try {
        // Transform politician
        const politician = transformPolitician(memberVote, voteDetail.chamber);
        if (!politician) {
          skippedVotes++;
          continue;
        }
        politicians.set(politician.id, politician);

        // Transform vote
        const vote = transformVote(
          voteDetail,
          memberVote,
          billId
        );

        if (!vote) {
          skippedVotes++;
          continue;
        }

        // Deduplicate on the same key the database uses:
        // UNIQUE(roll_call_id, politician_id). The key used to be
        // politician + bill + date, which omits the roll call entirely — so
        // every bill-less roll call a member voted on in one day (nominations,
        // procedural motions, en bloc confirmations) collapsed to a single
        // key and all but the first was discarded here. On 2025-12-18 that
        // silently threw away four of five Senate roll calls' member votes,
        // and because this logs at debug level nothing surfaced.
        const voteKey = voteDedupeKey(vote);
        if (seenVotes.has(voteKey)) {
          logger.debug(`Skipping duplicate vote: ${voteKey}`);
          continue;
        }
        seenVotes.add(voteKey);

        votes.push(vote);
        processedVotes++;
      } catch (error) {
        logger.error(`Failed to transform vote for ${memberVote.member.name}`, error);
        skippedVotes++;
      }
    }
  }

  logger.info(
    `Transform complete: ${processedVotes} votes processed, ${skippedVotes} skipped`
  );
  logger.info(
    `Unique records: ${politicians.size} politicians, ${bills.size} bills, ${rollCalls.size} roll calls`
  );

  return { politicians, bills, rollCalls, votes, refused };
}

/**
 * The session the source gives. The date decides only where there is none: a
 * vote on January 2, 2027 is still in the second session of the 119th Congress,
 * and by its year it would take the place of a vote from January 2025.
 */
const sessionOf = (vote: CongressVoteDetail, year: number): number =>
  (vote.session === 1 || vote.session === 2 ? vote.session : getSessionNumber(year));

/**
 * Why a House roll call must not be stored, or null when it may be.
 *
 * Two misreadings put words in members' mouths. An answer we do not know was
 * once stored as "Not Voting", for all 434 members on January 3, 2025. And a
 * ballot by name that lacks one voter can name the wrong Speaker. Nothing of
 * such a roll call is stored. run.ts reports it as an error, and the next run
 * reads it again.
 */
function whyNotStored(vote: CongressVoteDetail, memberVotes: CongressMemberVote[]): string | null {
  if (normalizeChamber(vote.chamber) !== 'house') return null;
  // The last days of a session are January 1 and 2 of the next year.
  const year = sessionYear(vote.congress, vote.session);
  const day = (vote.date ?? '').slice(0, 10);
  if (year && /^\d{4}-/.test(day) && (day < `${year}-01-03` || day >= `${year + 1}-01-03`)) {
    return `its date, ${day}, is not in session ${vote.session} of Congress ${vote.congress}`;
  }
  const named = isNamedBallot(vote.question);
  const answers = new Map<string, Answer>();

  for (const memberVote of memberVotes) {
    const { member, votePosition } = memberVote;
    const who = `${member.name} (${member.bioguideId || 'no Bioguide ID'})`;
    const answer = normalizeMemberVote(votePosition, vote.question);
    if (!answer) {
      return `${who} has the answer "${votePosition ?? ''}", which we do not know${vote.question ? '' : ', and the question is missing'}`;
    }
    if (!named) continue;
    if (!transformPolitician(memberVote, vote.chamber)) {
      return `${who} cannot be placed (state "${member.state ?? ''}")`;
    }
    const other = answers.get(member.bioguideId);
    if (other && answerWord(other) !== answerWord(answer)) {
      return `${who} is listed with two answers, "${answerWord(other)}" and "${answerWord(answer)}"`;
    }
    answers.set(member.bioguideId, answer);
  }

  if (!named) return null;
  if (!transformRollCall(vote, null)) return 'its date cannot be read';
  if (!answers.size) return 'it came without its members';
  if (!vote.officialAnswers) return "the House Clerk's record, which it is checked against, could not be read";
  const official = new Map(Object.entries(vote.officialAnswers));
  const listed = new Map([...answers].map(([member, answer]) => [member, answerWord(answer)]));
  const off = [...new Set([...official.keys(), ...listed.keys()])].filter((member) => official.get(member) !== listed.get(member));
  if (!off.length) return null;
  const said = (word: string | undefined) => (word ? `"${word}"` : 'nothing');
  return `${off.length} members have another answer in the House Clerk's record (${off.slice(0, 5).map((member) => `${member}: ${said(listed.get(member))} here, ${said(official.get(member))} there`).join('; ')})`;
}

// =============================================================================
// INDIVIDUAL TRANSFORM FUNCTIONS
// =============================================================================

/**
 * Transforms a member vote record into a Politician record.
 */
function transformPolitician(
  memberVote: CongressMemberVote,
  chamber: string
): Politician | null {
  const { member } = memberVote;

  // Validate BioGuide ID
  if (!member.bioguideId || !isValidBioguideId(member.bioguideId)) {
    logger.warn(`Invalid BioGuide ID: ${member.bioguideId} for ${member.name}`);
    return null;
  }

  // Validate state
  if (!member.state || !isValidStateCode(member.state)) {
    logger.warn(`Invalid state: ${member.state} for ${member.name}`);
    return null;
  }

  // Normalize chamber
  const normalizedChamber = normalizeChamber(chamber);
  if (!normalizedChamber) {
    logger.warn(`Invalid chamber: ${chamber} for ${member.name}`);
    return null;
  }

  // Normalize party
  const party = normalizeParty(member.party);

  // Get district (null for senators)
  const district =
    normalizedChamber === 'house' && member.district !== undefined
      ? String(member.district)
      : null;

  return {
    id: member.bioguideId,
    name: member.name,
    chamber: normalizedChamber,
    state: member.state.toUpperCase(),
    district,
    party,
    photo_url: getCongressionalPhotoUrl(member.bioguideId),
  };
}

/**
 * Transforms bill data from a vote record into a Bill record.
 */
function transformBill(
  billData: CongressVoteDetail['bill'],
  congress: number
): Bill | null {
  if (!billData) return null;

  const { type, number, title } = billData;

  // Generate stable bill ID
  const billId = generateBillId(congress, type, number);

  // Construct source URL
  const sourceUrl = getBillSourceUrl(congress, type, number);

  return {
    id: billId,
    // A vote record rarely carries the title. The stub keeps the row valid;
    // upsertBills never lets it overwrite a real title (see mergeBillRow).
    title: title || `${type.toUpperCase()} ${number}`,
    introduced_at: null, // Unknown from a vote record; the bill detail (extractIntroducedBills, fetchCRS, repairPlaceholderTitles) supplies it
    summary: null, // Will be populated by AI enrichment
    crs_summary: null, // Will be populated by fetchCRS
    policy_area: null, // Will be populated by fetchCRS
    source_url: sourceUrl,
  };
}

/**
 * Identity of a single member's vote, matching the database's own
 * UNIQUE(roll_call_id, politician_id) constraint. roll_call_id is always set
 * by transformVote; the bill/date fallback only guards hand-built records.
 */
function voteDedupeKey(vote: Vote): string {
  return vote.roll_call_id
    ? `${vote.roll_call_id}-${vote.politician_id}`
    : `${vote.politician_id}-${vote.bill_id}-${vote.voted_at}`;
}

/**
 * Transforms a member vote into a Vote record.
 */
function transformVote(
  voteDetail: CongressVoteDetail,
  memberVote: CongressMemberVote,
  billId: string | null
): Vote | null {
  // Validate required fields
  if (!memberVote.member.bioguideId) {
    return null;
  }

  if (!voteDetail.date) {
    logger.warn(`Missing vote date for roll call ${voteDetail.rollNumber}`);
    return null;
  }

  // Normalize vote position (and, on a Speaker election, who was named)
  const answer = normalizeMemberVote(memberVote.votePosition, voteDetail.question);
  if (!answer) {
    logger.warn(`Unknown vote position "${memberVote.votePosition}" for ${memberVote.member.name}; the vote is left out`);
    return null;
  }
  const { position, candidate } = answer;

  // Parse vote date as YYYY-MM-DD. Extract the year from the string directly
  // to avoid timezone drift: `new Date("2025-01-01").getFullYear()` returns
  // 2024 in negative-UTC-offset zones, which would shift the session number.
  const votedAt = voteDetail.date.split('T')[0];
  const yearStr = votedAt.split('-')[0];
  const year = parseInt(yearStr, 10);
  if (!Number.isFinite(year)) {
    logger.warn(`Unparseable vote date for roll ${voteDetail.rollNumber}: ${voteDetail.date}`);
    return null;
  }
  const session = sessionOf(voteDetail, year);

  // Construct source URL — chamber must be normalized for both the URL and
  // the roll_call_id. Synthetic "unknown" ids would collide across roll calls
  // from different chambers that happened to share a roll number.
  const chamber = normalizeChamber(voteDetail.chamber);
  if (!chamber) {
    logger.warn(`Skipping vote with unparseable chamber: ${voteDetail.chamber}`);
    return null;
  }
  const sourceUrl = getVoteSourceUrl(chamber, voteDetail.congress, session, voteDetail.rollNumber);
  if (!sourceUrl) {
    logger.warn(`Skipping vote with invalid roll-call identity: ${chamber} ${voteDetail.congress}/${session}/${voteDetail.rollNumber}`);
    return null;
  }
  const rollCallId = formatRollCallId(chamber, voteDetail.congress, session, voteDetail.rollNumber);

  return {
    politician_id: memberVote.member.bioguideId,
    bill_id: billId,
    roll_call_id: rollCallId,
    position,
    candidate,
    voted_at: votedAt,
    source_url: sourceUrl,
  };
}

/**
 * Builds a RollCall record (one per unique vote event).
 *
 * Uses the same formatRollCallId() the votes loop uses, so every vote row
 * with this roll_call_id will join cleanly to this roll_calls row.
 *
 * Returns null when the source data is incomplete enough that we'd produce
 * a colliding synthetic id (missing chamber) or unparseable session (bad
 * date string). Better to skip than to silently merge unrelated roll calls.
 */
function transformRollCall(
  voteDetail: CongressVoteDetail,
  billId: string | null
): RollCall | null {
  if (!voteDetail.date) return null;

  const chamber = normalizeChamber(voteDetail.chamber);
  if (!chamber) return null;

  const votedAt = voteDetail.date.split('T')[0];
  const yearStr = votedAt.split('-')[0];
  const year = parseInt(yearStr, 10);
  if (!Number.isFinite(year)) return null;

  const session = sessionOf(voteDetail, year);
  const id = formatRollCallId(chamber, voteDetail.congress, session, voteDetail.rollNumber);

  // Cap upstream text at 4000 chars. Congress.gov has historically returned
  // multi-KB description blobs; uncapped storage inflates row size and slows
  // dashboard reads. 4000 chars covers every reasonable question + description
  // and rejects malformed responses.
  const truncate = (s: string | undefined): string | null => {
    if (!s) return null;
    const trimmed = s.trim();
    if (!trimmed) return null;
    return trimmed.length > 4000 ? trimmed.slice(0, 4000) : trimmed;
  };

  return {
    id,
    bill_id: billId,
    question: truncate(voteDetail.question),
    description: truncate(voteDetail.description),
    // Already derived above for the id's session; persist it so consumers can
    // order by when the vote happened rather than when we ingested it.
    voted_at: votedAt,
  };
}

// =============================================================================
// NORMALIZATION HELPERS
// =============================================================================

/**
 * Normalizes chamber names to our schema values.
 */
function normalizeChamber(rawChamber: string): 'house' | 'senate' | null {
  const normalized = rawChamber.toLowerCase().trim();

  if (normalized === 'house' || normalized === 'h' || normalized === 'house of representatives') {
    return 'house';
  }

  if (normalized === 'senate' || normalized === 's') {
    return 'senate';
  }

  return null;
}

/**
 * Normalizes party names to consistent values.
 */
function normalizeParty(rawParty: string): string {
  const normalized = rawParty.toLowerCase().trim();

  const partyMap: Record<string, string> = {
    d: 'Democrat',
    democrat: 'Democrat',
    democratic: 'Democrat',
    r: 'Republican',
    republican: 'Republican',
    i: 'Independent',
    independent: 'Independent',
    id: 'Independent', // Independent Democrat
    l: 'Libertarian',
    libertarian: 'Libertarian',
  };

  return partyMap[normalized] || rawParty;
}

// =============================================================================
// BATCH PROCESSING
// =============================================================================

/**
 * Merges transformed data from multiple batches, handling deduplication.
 */
export function mergeTransformedData(
  batches: TransformedData[]
): TransformedData {
  const politicians = new Map<string, Politician>();
  const bills = new Map<string, Bill>();
  const rollCalls = new Map<string, RollCall>();
  const votes: Vote[] = [];
  const seenVotes = new Set<string>();

  for (const batch of batches) {
    // Merge politicians (later data overwrites earlier)
    for (const [id, politician] of batch.politicians) {
      politicians.set(id, politician);
    }

    // Merge bills (later data overwrites earlier)
    for (const [id, bill] of batch.bills) {
      // Preserve existing summary if present
      const existing = bills.get(id);
      if (existing?.summary && !bill.summary) {
        bill.summary = existing.summary;
      }
      bills.set(id, bill);
    }

    // Merge roll calls. Prefer the row with non-null question/description.
    for (const [id, rollCall] of batch.rollCalls) {
      const existing = rollCalls.get(id);
      if (!existing || (rollCall.question && !existing.question)) {
        rollCalls.set(id, rollCall);
      }
    }

    // Merge votes with deduplication (same key as the per-batch pass above).
    for (const vote of batch.votes) {
      const voteKey = voteDedupeKey(vote);
      if (!seenVotes.has(voteKey)) {
        seenVotes.add(voteKey);
        votes.push(vote);
      }
    }
  }

  return { politicians, bills, rollCalls, votes, refused: batches.flatMap((b) => b.refused ?? []) };
}

/**
 * Validates transformed data before loading.
 *
 * Returns an array of validation errors (empty if valid).
 */
export function validateTransformedData(data: TransformedData): string[] {
  const errors: string[] = [];

  // Validate politicians
  for (const [id, politician] of data.politicians) {
    if (!isValidBioguideId(id)) {
      errors.push(`Invalid politician ID: ${id}`);
    }
    if (!politician.name) {
      errors.push(`Missing name for politician: ${id}`);
    }
    if (!politician.chamber) {
      errors.push(`Missing chamber for politician: ${id}`);
    }
    if (!isValidStateCode(politician.state)) {
      errors.push(`Invalid state for politician ${id}: ${politician.state}`);
    }
  }

  // Validate bills
  for (const [id, bill] of data.bills) {
    if (!id) {
      errors.push('Bill with empty ID found');
    }
    if (!bill.title) {
      errors.push(`Missing title for bill: ${id}`);
    }
    if (!bill.source_url) {
      errors.push(`Missing source URL for bill: ${id}`);
    }
  }

  // Validate roll calls
  for (const [id, rollCall] of data.rollCalls) {
    if (!id) {
      errors.push('Roll call with empty id');
    }
    if (rollCall.bill_id && !data.bills.has(rollCall.bill_id)) {
      errors.push(`Roll call ${id} references unknown bill: ${rollCall.bill_id}`);
    }
  }

  // Validate votes
  for (const vote of data.votes) {
    if (!vote.politician_id) {
      errors.push('Vote with missing politician_id');
    }
    if (!data.politicians.has(vote.politician_id)) {
      errors.push(`Vote references unknown politician: ${vote.politician_id}`);
    }
    if (vote.bill_id && !data.bills.has(vote.bill_id)) {
      errors.push(`Vote references unknown bill: ${vote.bill_id}`);
    }
    if (!vote.source_url) {
      errors.push(`Vote missing source URL for politician ${vote.politician_id}`);
    }
    if (!['Yea', 'Nay', 'Present', 'Not Voting', 'Candidate'].includes(vote.position)) {
      errors.push(`Invalid vote position: ${vote.position}`);
    }
    if ((vote.position === 'Candidate') !== Boolean(vote.candidate)) {
      errors.push(`Vote by ${vote.politician_id} on ${vote.roll_call_id}: a candidate goes with position Candidate, and only with it`);
    }
  }

  return errors;
}

/**
 * Generates statistics about transformed data for logging.
 */
export function getTransformStats(data: TransformedData): Record<string, unknown> {
  const votesByPosition = {
    Yea: 0,
    Nay: 0,
    Present: 0,
    'Not Voting': 0,
    Candidate: 0,
  };

  for (const vote of data.votes) {
    votesByPosition[vote.position]++;
  }

  const politiciansByChamber = {
    house: 0,
    senate: 0,
  };

  for (const politician of data.politicians.values()) {
    politiciansByChamber[politician.chamber]++;
  }

  const politiciansByParty: Record<string, number> = {};
  for (const politician of data.politicians.values()) {
    politiciansByParty[politician.party] = (politiciansByParty[politician.party] || 0) + 1;
  }

  return {
    totalPoliticians: data.politicians.size,
    totalBills: data.bills.size,
    totalVotes: data.votes.length,
    votesByPosition,
    politiciansByChamber,
    politiciansByParty,
  };
}
