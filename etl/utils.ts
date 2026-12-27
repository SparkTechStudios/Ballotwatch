/**
 * ETL Utility Functions
 *
 * Common helpers for API requests, logging, date handling, and data validation.
 */

import type { VotePosition, ETLConfig } from './types.js';
// One builder for official roll-call URLs, shared with the API and the
// open-data exporter.
// @ts-ignore -- untyped JS module
import { officialRollCallUrl } from '../api/_lib/rollCallResult.js';
// @ts-ignore -- untyped JS module
import { isNamedBallot } from '../shared/namedBallot.js';

// =============================================================================
// LOGGING
// =============================================================================

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

let currentLogLevel = LogLevel.INFO;

export function setLogLevel(level: LogLevel): void {
  currentLogLevel = level;
}

function formatTimestamp(): string {
  return new Date().toISOString();
}

export function log(level: LogLevel, message: string, data?: unknown): void {
  if (level < currentLogLevel) return;

  const prefix = {
    [LogLevel.DEBUG]: '[DEBUG]',
    [LogLevel.INFO]: '[INFO]',
    [LogLevel.WARN]: '[WARN]',
    [LogLevel.ERROR]: '[ERROR]',
  }[level];

  const timestamp = formatTimestamp();
  const logLine = `${timestamp} ${prefix} ${message}`;

  if (level === LogLevel.ERROR) {
    console.error(logLine);
    if (data) console.error(JSON.stringify(data, null, 2));
  } else if (level === LogLevel.WARN) {
    console.warn(logLine);
    if (data) console.warn(JSON.stringify(data, null, 2));
  } else {
    console.log(logLine);
    if (data && level === LogLevel.DEBUG) {
      console.log(JSON.stringify(data, null, 2));
    }
  }
}

export const logger = {
  debug: (msg: string, data?: unknown) => log(LogLevel.DEBUG, msg, data),
  info: (msg: string, data?: unknown) => log(LogLevel.INFO, msg, data),
  warn: (msg: string, data?: unknown) => log(LogLevel.WARN, msg, data),
  error: (msg: string, data?: unknown) => log(LogLevel.ERROR, msg, data),
};

// =============================================================================
// API REQUEST HELPERS
// =============================================================================

const CONGRESS_API_BASE = 'https://api.congress.gov/v3';

/**
 * Longest one Congress.gov request may take. Without a limit a request to a
 * failing origin hung until Cloudflare gave up (about 2 minutes, then a 502),
 * three times per call with retry(). On 2026-12-05 and 12-06 that stretched
 * the bill listing from 5 minutes to 43 and the daily job hit its 60-minute
 * limit before writing the day's votes. A healthy list page of 250 bills
 * answers in a few seconds.
 */
export const CONGRESS_REQUEST_TIMEOUT_MS = 60_000;

interface RateLimitState {
  lastRequest: number;
  minInterval: number; // ms between requests
}

const rateLimitState: RateLimitState = {
  lastRequest: 0,
  minInterval: 200, // 5 requests per second max
};

async function waitForRateLimit(): Promise<void> {
  const now = Date.now();
  const elapsed = now - rateLimitState.lastRequest;

  if (elapsed < rateLimitState.minInterval) {
    const waitTime = rateLimitState.minInterval - elapsed;
    await sleep(waitTime);
  }

  rateLimitState.lastRequest = Date.now();
}

export async function fetchCongressApi<T>(
  endpoint: string,
  apiKey: string,
  params: Record<string, string | number> = {}
): Promise<T> {
  await waitForRateLimit();

  const url = new URL(`${CONGRESS_API_BASE}${endpoint}`);
  url.searchParams.set('api_key', apiKey);
  url.searchParams.set('format', 'json');

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  logger.debug(`Fetching: ${url.pathname}${url.search.replace(apiKey, 'REDACTED')}`);

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(CONGRESS_REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Congress API error: ${response.status} ${response.statusText}\n` +
      `Endpoint: ${endpoint}\n` +
      `Response: ${errorText}`
    );
  }

  const data = await response.json();
  return data as T;
}

// =============================================================================
// DATE UTILITIES
// =============================================================================

export function getDateRange(daysBack: number, now = new Date()): { fromDate: string; toDate: string } {
  const toDate = formatDate(now);

  const from = new Date(now);
  from.setUTCDate(from.getUTCDate() - daysBack);
  const fromDate = formatDate(from);

  return { fromDate, toDate };
}

export function formatDate(date: Date): string {
  return date.toISOString().split('T')[0];
}

export function parseDate(dateString: string): Date {
  // Handle various date formats from the API
  // "2024-01-15", "2024-01-15T10:30:00Z", etc.
  return new Date(dateString);
}

export function isValidDate(dateString: string): boolean {
  const date = parseDate(dateString);
  return !isNaN(date.getTime());
}

// =============================================================================
// VOTE POSITION NORMALIZATION
// =============================================================================

/** The spellings the clerks and the API print for the four plain answers. */
const KNOWN_ANSWERS: Record<string, VotePosition> = {
  yea: 'Yea', aye: 'Yea', yes: 'Yea',
  nay: 'Nay', no: 'Nay',
  present: 'Present', p: 'Present',
  'not voting': 'Not Voting', nv: 'Not Voting', absent: 'Not Voting',
};

/**
 * One member's answer on one roll call ("Yea", "Aye", "No", "NV"), as one of
 * our positions, or null when it is not an answer we know. When the question
 * is the election of the Speaker, any other word is the person the member
 * named, kept as the Clerk spells it.
 *
 * An unknown word, or none, is never read as "Not Voting". That is how 434
 * members got a missed vote for the election of January 3, 2025. It means the
 * vote was misread: see whyNotStored in transform.ts.
 */
export function normalizeMemberVote(
  rawPosition: string | null | undefined,
  question: string | null | undefined
): { position: VotePosition; candidate: string | null } | null {
  const word = (rawPosition ?? '').trim();
  const known = KNOWN_ANSWERS[word.toLowerCase()];
  if (known) return { position: known, candidate: null };
  return word && isNamedBallot(question) ? { position: 'Candidate', candidate: word } : null;
}

// =============================================================================
// BILL TITLES
// =============================================================================

// Bill titles the vote feeds cannot supply are stubs like "HR 915" or "S 12".
// Keep in step with PLACEHOLDER_TITLE_RE in api/_lib/indexGate.js (a test
// asserts the two patterns are identical).
export const PLACEHOLDER_TITLE_RE =
  /^(H\.?R\.?|S\.?|H\.?J\.?Res\.?|S\.?J\.?Res\.?|H\.?Con\.?Res\.?|S\.?Con\.?Res\.?|H\.?Res\.?|S\.?Res\.?)\s*\d+$/i;

export function isPlaceholderTitle(title: string | null | undefined): boolean {
  const t = String(title ?? '').trim();
  return t.length === 0 || PLACEHOLDER_TITLE_RE.test(t);
}

/**
 * The one rule for choosing between two titles for the same bill: a real
 * title always beats a stub, and the preferred source wins when both are
 * real (or both stubs). Used by the loader and the run-time merge.
 */
export function preferRealTitle(
  preferred: string | null | undefined,
  fallback: string | null | undefined
): string {
  if (preferred && !isPlaceholderTitle(preferred)) return preferred;
  if (fallback && !isPlaceholderTitle(fallback)) return fallback;
  return preferred || fallback || '';
}

/**
 * Inverse of generateBillId: "119-hr-1" -> { congress: 119, type: "hr", number: 1 }.
 */
export function parseBillId(id: string | null | undefined): { congress: number; type: string; number: number } | null {
  const m = /^(\d+)-([a-z]+)-(\d+)$/i.exec(String(id ?? ''));
  if (!m) return null;
  return { congress: parseInt(m[1], 10), type: m[2].toLowerCase(), number: parseInt(m[3], 10) };
}

// =============================================================================
// BILL ID GENERATION
// =============================================================================

/** The eight kinds of bills and resolutions, as Congress.gov and the bulk files write them. */
export const BILL_TYPES = ['hr', 's', 'hres', 'sres', 'hjres', 'sjres', 'hconres', 'sconres'] as const;
export type BillType = (typeof BILL_TYPES)[number];

/**
 * Generates a stable, deterministic bill ID from Congress.gov bill data.
 *
 * Format: "{congress}-{type}-{number}"
 * Example: "118-hr-1234"
 *
 * This ensures the same bill always gets the same ID, enabling proper deduplication.
 */
export function generateBillId(congress: number, type: string, number: number): string {
  // Normalize type to lowercase
  const normalizedType = type.toLowerCase().replace(/\./g, '');
  return `${congress}-${normalizedType}-${number}`;
}

/** The longest question or description of a vote that is stored. The longest real one is far below. */
export const MAX_VOTE_TEXT = 4000;

/**
 * Canonical formatter for roll_call_id and roll_calls.id.
 *
 * Format: "{chamber}-{congress}-{session}-{rollNumber}"
 * Example: "house-119-1-247"
 *
 * Single source of truth — every site that constructs a roll_call_id (extract,
 * transform, load, browser query, classifier, narration) must use this. One
 * character of format drift breaks the join chain silently between votes,
 * roll_calls, and roll_call_stats.
 */
export function formatRollCallId(
  chamber: string,
  congress: number,
  session: number,
  rollNumber: number
): string {
  return `${chamber.toLowerCase()}-${congress}-${session}-${rollNumber}`;
}

/**
 * @deprecated Use formatRollCallId. Kept as alias to avoid touching every call site.
 */
export const generateVoteKey = formatRollCallId;

// =============================================================================
// DATA VALIDATION
// =============================================================================

export function isValidBioguideId(id: string): boolean {
  // BioGuide IDs follow the pattern: one letter followed by 6 digits
  // Example: "A000360", "P000197"
  return /^[A-Z]\d{6}$/.test(id);
}

export function isValidStateCode(state: string): boolean {
  const validStates = [
    'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
    'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
    'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ',
    'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
    'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
    'DC', 'PR', 'GU', 'VI', 'AS', 'MP' // Include territories
  ];
  return validStates.includes(state.toUpperCase());
}

// =============================================================================
// PHOTO URL CONSTRUCTION
// =============================================================================

/**
 * Constructs the official Congressional photo URL from a BioGuide ID.
 *
 * These photos are hosted on bioguide.congress.gov and are public.
 */
export function getCongressionalPhotoUrl(bioguideId: string): string {
  // Official Congressional photos are available at this URL pattern
  return `https://bioguide.congress.gov/bioguide/photo/${bioguideId[0]}/${bioguideId}.jpg`;
}

// =============================================================================
// GENERAL UTILITIES
// =============================================================================

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Gets the session number (1 or 2) for a given year within a Congress.
 */
export function getSessionNumber(year: number): 1 | 2 {
  // Odd years are Session 1, even years are Session 2
  return year % 2 === 1 ? 1 : 2;
}

export function chunk<T>(array: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
}

/**
 * Retry a function with exponential backoff.
 */
export async function retry<T>(
  fn: () => Promise<T>,
  maxAttempts: number = 3,
  baseDelayMs: number = 1000,
  shouldRetry: (error: Error) => boolean = () => true
): Promise<T> {
  let lastError: Error | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      logger.warn(`Attempt ${attempt}/${maxAttempts} failed: ${lastError.message}`);
      if (!shouldRetry(lastError)) break;

      if (attempt < maxAttempts) {
        const delay = baseDelayMs * Math.pow(2, attempt - 1);
        logger.debug(`Retrying in ${delay}ms...`);
        await sleep(delay);
        // Asked again after the wait: a deadline can pass during it.
        if (!shouldRetry(lastError)) break;
      }
    }
  }

  throw lastError;
}

/**
 * A 4xx from Congress.gov (other than 429) is a definitive answer, not a
 * transient failure: retrying a 404 three times burns quota for nothing.
 */
export function isTransientCongressError(error: Error): boolean {
  const status = /Congress API error: (\d{3})/.exec(error.message)?.[1];
  if (!status) return true;
  return status === '429' || !status.startsWith('4');
}

/**
 * Loads configuration from environment variables with validation.
 */
export function loadConfig(): ETLConfig {
  const congressApiKey = process.env.CONGRESS_API_KEY;
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openaiApiKey = process.env.OPENAI_API_KEY;

  const errors: string[] = [];

  if (!congressApiKey) {
    errors.push('CONGRESS_API_KEY is required');
  }
  if (!supabaseUrl) {
    errors.push('SUPABASE_URL is required');
  }
  if (!supabaseServiceKey) {
    errors.push('SUPABASE_SERVICE_ROLE_KEY is required');
  }

  if (errors.length > 0) {
    throw new Error(`Configuration errors:\n${errors.join('\n')}`);
  }

  return {
    congressApiKey: congressApiKey!,
    supabaseUrl: supabaseUrl!,
    supabaseServiceKey: supabaseServiceKey!,
    openaiApiKey,
    daysBack: parseInt(process.env.ETL_DAYS_BACK || '7', 10),
    maxVotesPerRun: parseInt(process.env.ETL_MAX_VOTES || '100', 10),
    dryRun: process.env.ETL_DRY_RUN === 'true',
  };
}

/**
 * The official record URL for a roll call: the House Clerk page
 * (clerk.house.gov/Votes/{session year}{roll}) or the Senate LIS page. The
 * House year comes from congress + session (119th session 1 = 2025), never
 * from the clock: before this fix a 2025 vote loaded in 2026 got a 2026 URL.
 * Delegates to officialRollCallUrl in api/_lib/rollCallResult.js. Null when
 * the parts are not a valid roll call (non-positive roll, session not 1 or 2).
 */
export function getVoteSourceUrl(
  chamber: 'house' | 'senate',
  congress: number,
  session: number,
  rollNumber: number
): string | null {
  return officialRollCallUrl({ chamber, congress, session, roll: rollNumber });
}

/**
 * Constructs the official Congress.gov URL for a bill.
 */
export function getBillSourceUrl(congress: number, type: string, number: number): string {
  const typeMap: Record<string, string> = {
    hr: 'house-bill',
    s: 'senate-bill',
    hres: 'house-resolution',
    sres: 'senate-resolution',
    hjres: 'house-joint-resolution',
    sjres: 'senate-joint-resolution',
    hconres: 'house-concurrent-resolution',
    sconres: 'senate-concurrent-resolution',
  };

  const urlType = typeMap[type.toLowerCase()] || type.toLowerCase();
  return `https://www.congress.gov/bill/${congress}th-congress/${urlType}/${number}`;
}
