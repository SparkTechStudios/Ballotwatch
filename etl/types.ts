/**
 * ETL Type Definitions
 *
 * These types define the data structures used throughout the ETL pipeline,
 * mapping Congress.gov API responses to our Supabase schema.
 */

// =============================================================================
// DATABASE SCHEMA TYPES (Target)
// =============================================================================

export interface Politician {
  id: string;              // BioGuide ID (e.g., "A000360")
  name: string;
  chamber: 'house' | 'senate';
  state: string;           // Two-letter state code
  district: string | null; // null for senators
  party: string;
  photo_url: string | null;
}

export interface Bill {
  id: string;              // Format: "{congress}-{type}-{number}" e.g., "118-hr-1"
  title: string;
  introduced_at: string | null; // ISO date string; null until Congress.gov supplies it
  summary?: null;          // Held guesses made from the title; the import never writes it (api/_lib/billSummary.js)
  crs_summary: string | null; // Official CRS summary from Congress.gov
  policy_area: string | null; // e.g., "Healthcare", "Defense", from Congress.gov policyArea
  source_url: string;
  // Sponsor enrichment (migration 006). Optional so older callers compile.
  sponsor_bioguide_id?: string | null;
  sponsor_name?: string | null;
  sponsor_party?: string | null;
  sponsor_state?: string | null;
  legislative_stage?: string | null; // see shared/legislativeStage.ts
}

/**
 * One row per (bill, committee, subcommittee) referral.
 * Persisted to bill_committee_routings.
 */
export interface BillCommitteeRouting {
  bill_id: string;
  committee_code: string;
  committee_name: string | null;
  subcommittee_code: string | null;
  subcommittee_name: string | null;
  chamber: string | null;
  referred_at: string | null;        // ISO date
  activity_type: string | null;      // referred_to | reported_by | discharged_from | committee_consideration | markup
  /** No column: what a row that we do not have yet gets where the list leaves the day or the step open (billRows.ts). */
  guess?: { referred_at: string | null; activity_type: string };
}

/**
 * One row per (bill, cosponsor).
 * Persisted to bill_cosponsors.
 */
export interface BillCosponsor {
  bill_id: string;
  bioguide_id: string;
  // Days, as "2026-12-26". A row leaves one out that is not known: what is stored stays.
  cosponsored_at?: string | null;
  withdrawn_at?: string | null;      // null while still active
}

export interface Vote {
  id?: number;             // Auto-generated
  politician_id: string;   // References politicians.id (BioGuide ID)
  bill_id: string | null;  // References bills.id (can be null for procedural votes)
  roll_call_id: string;    // Format: "{chamber}-{congress}-{session}-{rollNumber}"
  position: VotePosition;
  /** Who the member named; set exactly when position is 'Candidate'. */
  candidate?: string | null;
  voted_at: string;        // ISO date string
  source_url: string;
}

/**
 * One unique roll call (legislative vote event), identified by chamber,
 * congress, session, and roll number. The same roll call is referenced by
 * up to 535 vote rows (one per voting member). Source of truth for the
 * vote question and description text.
 */
export interface RollCall {
  id: string;              // Format: "{chamber}-{congress}-{session}-{rollNumber}"
  bill_id: string | null;  // null for purely procedural roll calls
  question: string | null; // e.g., "On Motion to Recommit"
  description: string | null;
  // The day the vote was actually taken (YYYY-MM-DD). Distinct from
  // created_at, which is when WE ingested the row. Backfilling history writes
  // old votes with fresh created_at values, so ingest time cannot be used to
  // order a "latest activity" feed.
  voted_at: string | null;
}

export interface MemberStats {
  politician_id: string;
  congress: number;
  total_votes: number;
  yea_count: number;
  nay_count: number;
  present_count: number;
  not_voting_count: number;
  party_loyalty_pct: number;
  updated_at: string;
}

/** 'Candidate' is a vote by name: the election of the Speaker (shared/namedBallot.js). */
export type VotePosition = 'Yea' | 'Nay' | 'Present' | 'Not Voting' | 'Candidate';

export interface BillArticle {
  bill_id: string;
  url: string;
  publisher: string;
  headline: string;
  published_at: string;
}

// =============================================================================
// CONGRESS.GOV API RESPONSE TYPES (Source)
// =============================================================================

// House Vote List Response
export interface CongressVoteListResponse {
  votes: CongressVoteListItem[];
  pagination: {
    count: number;
    next?: string;
  };
}

export interface CongressVoteListItem {
  congress: number;
  chamber: string;
  rollNumber: number;
  date: string;
  url: string;
}

// House Vote Detail Response
export interface CongressVoteDetailResponse {
  vote: CongressVoteDetail;
}

export interface CongressVoteDetail {
  congress: number;
  chamber: string;
  session: number;
  rollNumber: number;
  date: string;
  updateDate: string;
  question: string;
  description: string;
  voteType: string;
  result: string;
  bill?: {
    congress: number;
    type: string;
    number: number;
    title?: string;
    url?: string;
  };
  amendment?: {
    congress: number;
    type: string;
    number: number;
  };
  votes: CongressMemberVote[];
  /** On a ballot by name, each member's answer in the House Clerk's own list, by Bioguide ID. */
  officialAnswers?: Record<string, string>;
}

export interface CongressMemberVote {
  member: {
    bioguideId: string;
    name: string;
    party: string;
    state: string;
    district?: number;
  };
  votePosition: string;
}

// Member/Politician Response
export interface CongressMemberResponse {
  members: CongressMember[];
  pagination: {
    count: number;
    next?: string;
  };
}

export interface CongressMember {
  bioguideId: string;
  name: string;
  partyName: string;
  state: string;
  district?: number;
  depiction?: {
    imageUrl?: string;
  };
  terms: {
    item: CongressMemberTerm[];
  };
  url: string;
}

export interface CongressMemberTerm {
  chamber: string;
  startYear: number;
  endYear?: number;
}

// Bill Response
export interface CongressBillResponse {
  bill: CongressBill;
}

export interface CongressBill {
  congress: number;
  type: string;
  number: number;
  title: string;
  introducedDate: string;
  updateDate: string;
  latestAction?: {
    actionDate: string;
    text: string;
  };
  summaries?: {
    summary: Array<{
      text: string;
      versionCode: string;
    }>;
  };
  url: string;
}

// =============================================================================
// INTERNAL PIPELINE TYPES
// =============================================================================

export interface ExtractedVoteData {
  vote: CongressVoteDetail;
  memberVotes: CongressMemberVote[];
  rawResponse: unknown; // For debugging/logging
}

/** What a vote in the Senate was about, in the words of the Senate's list. */
export interface SenateWords {
  question: string;
  description: string;
}

export interface TransformedData {
  politicians: Map<string, Politician>;
  bills: Map<string, Bill>;
  rollCalls: Map<string, RollCall>;
  votes: Vote[];
  // House roll calls left out whole, and why (transform.ts). The next run reads them again.
  refused?: string[];
  // How every listed roll call ended, in the chamber's own word, by roll-call
  // id (VoteExtractReport); emitted only by the votes phase.
  officialResults?: Map<string, string>;
  senateWords?: Map<string, SenateWords>;
  // Optional bill-enrichment data; emitted only by extractIntroducedBills.
  // Persisted in strict order (bills → routings → cosponsors) per eng-review D19.
  billCommitteeRoutings?: BillCommitteeRouting[];
  billCosponsors?: BillCosponsor[];
  // Unknown committee codes encountered during transform (logged ETL-only).
  unknownCommitteeCodes?: Array<{ committee_code: string; subcommittee_code: string | null }>;
}

export interface LoadResult {
  politiciansUpserted: number;
  billsUpserted: number;
  rollCallsUpserted: number;
  votesInserted: number;
  billCommitteeRoutingsUpserted?: number;
  billCosponsorsUpserted?: number;
  unknownCommitteeCodesLogged?: number;
  errors: string[];
}

export interface ETLConfig {
  congressApiKey: string;
  supabaseUrl: string;
  supabaseServiceKey: string;
  openaiApiKey?: string;
  daysBack: number;        // How many days of votes to fetch
  maxVotesPerRun: number;  // Limit to prevent runaway API calls
  dryRun: boolean;         // If true, don't write to DB
}

export interface ETLRunResult {
  success: boolean;
  extractedVotes: number;
  transformedRecords: {
    politicians: number;
    bills: number;
    votes: number;
  };
  loadResult?: LoadResult;
  errors: string[];
  startTime: Date;
  endTime: Date;
}
