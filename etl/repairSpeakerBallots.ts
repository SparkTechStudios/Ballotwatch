#!/usr/bin/env npx tsx
/**
 * Put back the names members called out in one election of the Speaker.
 *
 * Until 0.16.2 the importer knew four answers, so a vote for a person was
 * stored as "Not Voting": all 434 members in the January 3, 2025 election
 * (house-119-1-2). It also added one missed vote to each of those members'
 * totals for the Congress.
 *
 * For that one roll call this script
 *   1. gives every "Not Voting" row the name the House Clerk has for that
 *      member. The whole ballot goes in one statement, because pages count the
 *      winner from these rows: half a ballot names the wrong one.
 *   2. takes the one missed vote out of those members' totals (member_stats,
 *      not_voting_count), in one statement too. No other number and no other
 *      member is touched: the vote was in their total all along.
 * roll_call_stats counts yes and no by party. This vote has neither, before or
 * after, so there is nothing to recalculate there.
 * After each statement it reads the rows back and compares them.
 *
 * Nothing is written unless all of it lines up: the Clerk's list adds up to
 * the Clerk's own totals, the two member lists match by Bioguide ID, every
 * stored row is right already or a "Not Voting" with an official name, and
 * every member's missed votes are right already or exactly one too many.
 *
 * Release order: migration 20261226110000_named_ballots.sql, the deploy, then
 * this script, not while the daily update runs. The site works before and
 * after each step. A second run finds nothing to do and writes nothing.
 *
 * Usage:
 *   npx tsx --env-file=.env etl/repairSpeakerBallots.ts                          # dry run of house-119-1-2
 *   npx tsx --env-file=.env etl/repairSpeakerBallots.ts --execute house-119-1-2  # apply
 *   npx tsx etl/repairSpeakerBallots.ts --official house-119-1-2                 # the Clerk's count only, no database
 * Another election: add its id for a dry run. To apply it, the owner has to
 * approve it first; then --execute <id> --also-approved.
 *
 * Environment: SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY
 */

import { createClient } from '@supabase/supabase-js';
import { answerWord, clerkXmlUrl, fetchClerkXml, parseClerkBallot, type OfficialBallot } from './clerkBallot.js';
// @ts-ignore -- untyped JS module
import { parseRollCallId } from '../api/_lib/rollCallResult.js';
// @ts-ignore -- untyped JS module
import { candidateLine, countCandidates, isNamedBallot, namedBallotResult, withCandidate } from '../shared/namedBallot.js';

/** The one roll call the owner approved changing. */
export const APPROVED = 'house-119-1-2';

const COMMAND = 'npx tsx --env-file=.env etl/repairSpeakerBallots.ts';
const PAGE = 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = any;

export interface StoredVote {
  id: number;
  politician_id: string;
  position: string;
  candidate?: string | null;
  voted_at: string;
  source_url: string;
}

const TOTALS = ['total_votes', 'yea_count', 'nay_count', 'present_count', 'not_voting_count', 'party_loyalty_pct'] as const;
export type StoredTotals = { politician_id: string } & Record<(typeof TOTALS)[number], number>;

export interface BallotPlan {
  updates: StoredVote[];
  alreadyRight: number;
  problems: string[];
}

/** What the stored ballot needs, and every reason not to touch it. */
export function planBallot(official: OfficialBallot, rows: StoredVote[]): BallotPlan {
  const plan: BallotPlan = { updates: [], alreadyRight: 0, problems: [] };
  const stored = new Set(rows.map((r) => r.politician_id));
  if (stored.size !== rows.length) plan.problems.push('a member has more than one stored row');
  for (const member of official.answers.keys()) {
    if (!stored.has(member)) plan.problems.push(`${member} voted in the official record but has no stored row`);
  }
  for (const row of rows) {
    const answer = official.answers.get(row.politician_id);
    if (!answer) plan.problems.push(`${row.politician_id} has a stored row but is not in the official record`);
    else if (row.position === answer.position && (row.candidate ?? null) === answer.candidate) plan.alreadyRight += 1;
    else if (row.position === 'Not Voting' && answer.candidate) plan.updates.push(row);
    else plan.problems.push(`${row.politician_id} is stored as "${answerWord(row)}", officially "${answerWord(answer)}"`);
  }
  return plan;
}

export interface TotalsPlan {
  /** The totals of every member on the ballot as they must be afterwards. */
  after: Map<string, StoredTotals>;
  updates: StoredTotals[];
  problems: string[];
}

/**
 * The same members' totals. `missedElsewhere` is how often each is stored as
 * "Not Voting" on the other roll calls of that Congress. A missed vote may
 * become a vote cast, once, for a member who named somebody. Any other
 * difference means the totals are out of date, and is not ours to fix.
 */
export function planTotals(official: OfficialBallot, totals: StoredTotals[], missedElsewhere: Map<string, number>): TotalsPlan {
  const plan: TotalsPlan = { after: new Map(), updates: [], problems: [] };
  const stored = new Map(totals.map((t) => [t.politician_id, t]));
  for (const [member, answer] of official.answers) {
    const before = stored.get(member);
    if (!before) {
      plan.problems.push(`${member} has no totals for this Congress`);
      continue;
    }
    const missed = (missedElsewhere.get(member) ?? 0) + (answer.position === 'Not Voting' ? 1 : 0);
    const after = { ...before, not_voting_count: missed };
    plan.after.set(member, after);
    if (before.not_voting_count === missed) continue;
    if (answer.candidate && before.not_voting_count === missed + 1) plan.updates.push(after);
    else plan.problems.push(`${member} has ${before.not_voting_count} missed votes in the totals, but ${missed} in the votes. Run the daily update first`);
  }
  return plan;
}

function describe(ballot: OfficialBallot, log: (line: string) => void): void {
  const counts = countCandidates([...ballot.answers.values()]);
  const plain = (position: string) => [...ballot.answers.values()].filter((a) => a.position === position).length;
  log(`${ballot.id}  ${ballot.question}`);
  log(`  official source:   ${clerkXmlUrl(ballot.id)}`);
  log(`  members listed:    ${ballot.answers.size}, equal to the Clerk's totals`);
  for (const c of counts) log(`    ${c.candidate.padEnd(16)} ${c.votes}`);
  log(`    ${'Present'.padEnd(16)} ${plain('Present')}`);
  log(`    ${'Not Voting'.padEnd(16)} ${plain('Not Voting')}`);
  log(`  result:            ${namedBallotResult(counts)}`);
}

const rowsOf = <T>({ data, error }: { data: T[] | null; error: { message: string } | null }, table: string): T[] => {
  if (error) throw new Error(`${table} could not be read: ${error.message}`);
  return data ?? [];
};

async function readBallot(client: Client, rollCallId: string): Promise<{ rows: StoredVote[]; hasColumn: boolean }> {
  let hasColumn = true;
  const res = await withCandidate((extra: string) => {
    hasColumn = extra !== '';
    return client.from('votes').select(`id, politician_id, position, voted_at, source_url${extra}`).eq('roll_call_id', rollCallId).order('id').limit(PAGE);
  });
  return { rows: rowsOf<StoredVote>(res, 'votes'), hasColumn };
}

async function readTotals(client: Client, congress: number, members: string[]): Promise<StoredTotals[]> {
  const rows: StoredTotals[] = [];
  for (let i = 0; i < members.length; i += 200) {
    const some = members.slice(i, i + 200);
    rows.push(...rowsOf<StoredTotals>(await client.from('member_stats').select(['politician_id', ...TOTALS].join(', ')).eq('congress', congress).in('politician_id', some), 'member_stats'));
  }
  return rows;
}

/** How often each member is stored as "Not Voting" in one Congress, this ballot left out. */
async function readMissedElsewhere(client: Client, congress: number, rollCallId: string): Promise<Map<string, number>> {
  const missed = new Map<string, number>();
  for (let from = 0; ; from += PAGE) {
    const page = rowsOf<{ politician_id: string; roll_call_id: string }>(
      await client.from('votes').select('politician_id, roll_call_id')
        .eq('position', 'Not Voting')
        .or(`roll_call_id.like.house-${congress}-%,roll_call_id.like.senate-${congress}-%`)
        .order('id', { ascending: true })
        .range(from, from + PAGE - 1),
      'votes');
    for (const v of page) if (v.roll_call_id !== rollCallId) missed.set(v.politician_id, (missed.get(v.politician_id) ?? 0) + 1);
    if (page.length < PAGE) return missed;
  }
}

const sum = (rows: Iterable<StoredTotals>, key: (typeof TOTALS)[number]): number => [...rows].reduce((n, r) => n + r[key], 0);

export interface RepairOptions {
  client: Client;
  rollCallId: string;
  execute: boolean;
  fetcher?: typeof fetch;
  log?: (line: string) => void;
}

/** Returns the process exit code: 0 when done, 1 when it refused or stopped. */
export async function repairSpeakerBallot({ client, rollCallId: id, execute, fetcher = fetch, log = console.log }: RepairOptions): Promise<number> {
  log(`Speaker ballot ${id}: ${execute ? 'EXECUTE' : 'dry run'}\n`);
  const [call] = rowsOf<{ question: string }>(await client.from('roll_calls').select('id, question').eq('id', id).limit(1), 'roll_calls');
  if (!isNamedBallot(call?.question)) {
    log(`REFUSED: ${id} ${call ? `is stored as "${call.question ?? ''}", not an election of the Speaker` : 'is not in roll_calls'}. Nothing was written.`);
    return 1;
  }

  const official = parseClerkBallot(await fetchClerkXml(id, fetcher, 30_000), id);
  describe(official, log);
  const members = [...official.answers.keys()];
  const congress = parseRollCallId(id).congress as number;

  const { rows, hasColumn } = await readBallot(client, id);
  const ballot = planBallot(official, rows);
  log(`  stored rows:       ${rows.length}, ${ballot.alreadyRight} right already, ${ballot.updates.length} to correct`);
  for (const c of countCandidates(ballot.updates.map((r) => official.answers.get(r.politician_id)))) {
    log(`    "Not Voting" -> ${c.candidate}: ${c.votes}`);
  }

  const before = await readTotals(client, congress, members);
  const totals = planTotals(official, before, await readMissedElsewhere(client, congress, id));
  log(`  totals, Congress ${congress}: ${before.length} members, ${totals.updates.length} with one missed vote too many`);
  log(`    missed votes     ${sum(before, 'not_voting_count')} -> ${sum(totals.after.values(), 'not_voting_count')}`);
  log(`    all votes        ${sum(before, 'total_votes')}, as before. So are yes, no, present and party loyalty.\n`);

  const problems = [...ballot.problems, ...totals.problems];
  if (problems.length) {
    for (const problem of problems.slice(0, 20)) log(`PROBLEM: ${problem}`);
    if (problems.length > 20) log(`and ${problems.length - 20} more problems`);
    log('REFUSED: the official record and what is stored do not line up. Nothing was written.');
    return 1;
  }
  if (!ballot.updates.length && !totals.updates.length) {
    log('Nothing to do: the votes and the totals are right already. Nothing was written.');
    return 0;
  }
  if (!execute) {
    if (!hasColumn) log('votes.candidate does not exist yet. Apply 20261226110000_named_ballots.sql before --execute.');
    log(`Dry run: ${ballot.updates.length} votes and ${totals.updates.length} members' totals would change. Nothing was written.`);
    log(`To apply: ${COMMAND} --execute ${id}${id === APPROVED ? '' : ' --also-approved'}`);
    return 0;
  }
  if (!hasColumn) {
    log('REFUSED: votes.candidate does not exist. Apply 20261226110000_named_ballots.sql first. Nothing was written.');
    return 1;
  }

  if (ballot.updates.length) {
    // What to put back if this has to be undone.
    log(`BACKUP, votes that were "Not Voting" (id): ${JSON.stringify(ballot.updates.map((r) => r.id))}`);
    const whole = rows.map(({ politician_id, voted_at, source_url }) => ({
      politician_id, roll_call_id: id, ...official.answers.get(politician_id), voted_at, source_url,
    }));
    const { error } = await client.from('votes').upsert(whole, { onConflict: 'roll_call_id,politician_id' });
    if (error) {
      log(`STOPPED: the ballot was not saved: ${error.message}. It is one statement, so all of it is in or none. Run the same command again.`);
      return 1;
    }
    log(`votes: the whole ballot was saved in one statement, ${whole.length} rows`);
    const { rows: now } = await readBallot(client, id);
    const check = planBallot(official, now);
    const sameRows = now.length === rows.length && now.every((r, i) => r.id === rows[i].id);
    if (check.problems.length || check.updates.length || !sameRows) {
      log(`STOPPED: the stored rows are not the Clerk's list: ${check.problems[0] ?? (sameRows ? `${check.updates.length} rows still say "Not Voting"` : 'rows were added or lost')}.`);
      return 1;
    }
    log(`votes: read back, all ${now.length} rows equal the Clerk's list (${candidateLine(countCandidates(now))})`);
  }

  if (totals.updates.length) {
    log(`BACKUP, members whose not_voting_count was one higher: ${JSON.stringify(totals.updates.map((t) => t.politician_id))}`);
    const { error } = await client.from('member_stats').upsert(
      totals.updates.map((t) => ({ politician_id: t.politician_id, congress, not_voting_count: t.not_voting_count, updated_at: new Date().toISOString() })),
      { onConflict: 'politician_id,congress' });
    if (error) {
      log(`STOPPED: the totals were not saved: ${error.message}. The names are in. These members still have one missed vote too many until you run the same command again.`);
      return 1;
    }
    log(`totals: saved in one statement, ${totals.updates.length} members`);
    const now = await readTotals(client, congress, members);
    const off = now.filter((t) => TOTALS.some((key) => t[key] !== totals.after.get(t.politician_id)?.[key]));
    if (now.length !== before.length || off.length) {
      log(`STOPPED: ${off.length} of ${now.length} members' totals are not as planned (${off.slice(0, 5).map((t) => t.politician_id).join(', ')}). Is the daily update running? Run the same command again when it is done.`);
      return 1;
    }
    log(`totals: read back, one missed vote fewer for each of them, and no other number moved`);
  }
  log('\nDone. Run the same command again to check: it must find nothing to do.');
  return 0;
}

export type Request = { mode: 'official' | 'dry' | 'execute'; rollCallId: string };

/** Reads the command line. Anything unclear is an error, never a guess. */
export function parseArgs(argv: string[]): Request | { error: string } {
  const flags = argv.filter((a) => a.startsWith('-'));
  const ids = argv.filter((a) => !a.startsWith('-')).map((a) => a.toLowerCase());
  const unknown = flags.find((f) => !['--execute', '--official', '--also-approved'].includes(f));
  if (unknown) return { error: `Unknown option ${unknown}.` };
  if (ids.length > 1) return { error: 'One roll call at a time.' };
  const has = (flag: string) => flags.includes(flag);
  if (has('--execute') && has('--official')) return { error: 'Use --execute or --official, not both.' };
  const mode = has('--execute') ? 'execute' : has('--official') ? 'official' : 'dry';
  if (!ids.length && mode !== 'dry') return { error: `--${mode} needs the roll call (--${mode} ${APPROVED}).` };
  const rollCallId = ids[0] ?? APPROVED;
  if (!clerkXmlUrl(rollCallId)) return { error: `"${rollCallId}" is not a House roll call id such as ${APPROVED}.` };
  if (mode === 'execute' && rollCallId !== APPROVED && !has('--also-approved')) {
    return { error: `REFUSED: only ${APPROVED} is approved to change. If the owner approved ${rollCallId} too, add --also-approved.` };
  }
  return { mode, rollCallId };
}

async function main(argv: string[]): Promise<number> {
  const request = parseArgs(argv);
  if ('error' in request) {
    console.error(`${request.error} Nothing was written.`);
    return 1;
  }
  const { mode, rollCallId } = request;
  if (mode === 'official') {
    describe(parseClerkBallot(await fetchClerkXml(rollCallId, fetch, 30_000), rollCallId), console.log);
    return 0;
  }
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error(`Missing SUPABASE_URL (or VITE_SUPABASE_URL) or SUPABASE_SERVICE_ROLE_KEY. Put them in .env and run ${COMMAND}. With --official <roll call id> no database is needed.`);
    return 1;
  }
  return repairSpeakerBallot({
    client: createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } }),
    rollCallId,
    execute: mode === 'execute',
  });
}

if (process.argv[1]?.endsWith('repairSpeakerBallots.ts')) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
