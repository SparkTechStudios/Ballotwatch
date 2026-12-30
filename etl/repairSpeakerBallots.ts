#!/usr/bin/env npx tsx
/**
 * Put back the names members called out in one election of the Speaker.
 *
 * Until 0.16.2 the importer knew four answers, so a vote for a person was
 * stored as "Not Voting": all 434 members in the January 3, 2025 election
 * (house-119-1-2). It also added one missed vote to each of those members'
 * totals for the Congress.
 *
 * This script only reads. It compares that one roll call with the House
 * Clerk's record and, with --sql, writes two files: the repair, and the way
 * back. The repair is one transaction. It
 *   1. gives every "Not Voting" row the name the Clerk has for that member
 *      (votes.position and votes.candidate, no other column), and
 *   2. takes the one missed vote out of those members' totals (member_stats,
 *      not_voting_count). No other number and no other member is touched: the
 *      vote was in their total all along.
 * Names and totals go in together or not at all: pages count the winner from
 * these rows, and names without the totals would leave a missed vote on 434
 * members. It changes a row only if it is still what this script read, counts
 * what it changed, compares the ballot and the totals once more, and undoes
 * itself when anything is off. roll_call_stats counts yes and no by party.
 * This vote has neither, so there is nothing to recalculate there.
 *
 * No file is written unless all of it lines up: the Clerk's list adds up to
 * the Clerk's own totals, the two member lists match by Bioguide ID, every
 * stored row is right already or a "Not Voting" with an official name, and
 * every member's missed votes are right already or exactly one too many.
 *
 * Release order: migration 20261226110000_named_ballots.sql, the deploy, then
 * this. The site works before and after each step. Never while the daily
 * update or a backfill runs: they read the votes, work on them for minutes and
 * then write the totals, so they would put the missed votes back. Look right
 * before and right after that no run of any workflow is waiting or going on
 * (gh run list --status queued, --status in_progress). Afterwards this script
 * finds nothing to do; if a run did overlap, look again once it is over.
 *
 * Usage:
 *   npx tsx --env-file=.env etl/repairSpeakerBallots.ts                      # a look at house-119-1-2
 *   npx tsx --env-file=.env etl/repairSpeakerBallots.ts --sql house-119-1-2  # and write speaker-repair-….sql and speaker-undo-….sql here
 *   supabase db query --linked -f speaker-repair-house-119-1-2.sql           # apply
 *   npx tsx --env-file=.env etl/repairSpeakerBallots.ts                      # again: must find nothing to do
 *   npx tsx etl/repairSpeakerBallots.ts --official house-119-1-2             # the Clerk's count only, no database
 * Another election: add its id for a look. To write its files, the owner has to
 * approve it, and --also-approved has to be added.
 *
 * Environment: SUPABASE_URL (or VITE_SUPABASE_URL) and a key that can read,
 * SUPABASE_SERVICE_ROLE_KEY or VITE_SUPABASE_ANON_KEY.
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { answerWord, clerkXmlUrl, countAnswers, fetchClerkXml, parseClerkBallot, type OfficialBallot } from './clerkBallot.js';
// @ts-ignore -- untyped JS module
import { parseRollCallId } from '../api/_lib/rollCallResult.js';
// @ts-ignore -- untyped JS module
import { countCandidates, isNamedBallot, namedBallotResult, withCandidate } from '../shared/namedBallot.js';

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

const quote = (text: string): string => `'${text.replace(/'/g, "''")}'`;
const values = (rows: Array<Array<string | number>>): string => rows.map((row) => `    (${row.map((v) => (typeof v === 'number' ? v : quote(v))).join(', ')})`).join(',\n');

/** One statement for Postgres, so all of it happens or none. `steps` raise an error when a row is not as it was read. */
const transaction = (title: string, steps: string[]): string => `-- ${title}
-- Written by etl/repairSpeakerBallots.ts. All of it happens or none.
DO $do$
DECLARE
  n INTEGER;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  -- Writers wait, readers go on.
  LOCK TABLE public.votes, public.member_stats IN SHARE ROW EXCLUSIVE MODE;
${steps.join('\n')}
END
$do$;
`;

const changed = (rows: number, what: string): string => `  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> ${rows} THEN
    RAISE EXCEPTION '% of ${rows} ${what} are still as they were read. Nothing was changed.', n;
  END IF;`;

/** The repair and the way back, from two plans that found no problem. */
export function repairSql(official: OfficialBallot, congress: number, ballot: BallotPlan, totals: TotalsPlan): { repair: string; undo: string } {
  const id = quote(official.id);
  const votes = ballot.updates.map((r) => [r.id, r.politician_id, official.answers.get(r.politician_id)!.candidate!]);
  const missed = totals.updates.map((t) => [t.politician_id, t.not_voting_count]);
  // Whose totals the undo counts again: the same members, nobody who joined the ballot later.
  const members = (votes.length ? ballot.updates : totals.updates).map((r) => r.politician_id);
  const setVotes = (set: string, was: string): string[] => (votes.length ? [`  UPDATE public.votes v SET ${set}
  FROM (VALUES
${values(votes)}
  ) AS a(id, member, name)
  WHERE v.id = a.id AND v.politician_id = a.member AND v.roll_call_id = ${id} AND ${was};
${changed(votes.length, 'votes')}`] : []);
  const missedNow = `(SELECT count(*) FROM public.votes v WHERE v.politician_id = s.politician_id AND v.position = 'Not Voting'
      AND (v.roll_call_id LIKE 'house-${congress}-%' OR v.roll_call_id LIKE 'senate-${congress}-%'))`;
  return {
    repair: transaction(`${official.id}: ${votes.length} votes get their name, ${missed.length} totals lose one missed vote.`, [
      ...setVotes("position = 'Candidate', candidate = a.name", "v.position = 'Not Voting' AND v.candidate IS NULL"),
      ...(missed.length ? [`  UPDATE public.member_stats s SET not_voting_count = a.missed, updated_at = now()
  FROM (VALUES
${values(missed)}
  ) AS a(member, missed)
  WHERE s.politician_id = a.member AND s.congress = ${congress} AND s.not_voting_count = a.missed + 1;
${changed(missed.length, 'totals')}`] : []),
      `  SELECT count(*) INTO n FROM (
    SELECT coalesce(candidate, position) AS answer, count(*) AS votes FROM public.votes WHERE roll_call_id = ${id} GROUP BY 1
    EXCEPT VALUES
${values([...countAnswers(official.answers.values())])}
  ) AS other;
  IF n <> 0 OR (SELECT count(*) FROM public.votes WHERE roll_call_id = ${id}) <> ${official.answers.size} THEN
    RAISE EXCEPTION 'The ballot would not be the House Clerk''s. Nothing was changed.';
  END IF;
  SELECT count(*) INTO n FROM public.member_stats s
  WHERE s.congress = ${congress} AND s.politician_id IN (SELECT politician_id FROM public.votes WHERE roll_call_id = ${id})
    AND s.not_voting_count <> ${missedNow};
  IF n <> 0 THEN
    RAISE EXCEPTION '% members would have totals that are not their votes. Nothing was changed.', n;
  END IF;`]),
    // Later votes count too, so the undo counts the missed votes as they are then.
    undo: transaction(`${official.id}: takes the repair back. The missed votes are counted again, so votes that came in later stay in.`, [
      ...setVotes("position = 'Not Voting', candidate = NULL", "v.position = 'Candidate' AND v.candidate = a.name"),
      `  UPDATE public.member_stats s SET not_voting_count = ${missedNow}, updated_at = now()
  WHERE s.congress = ${congress} AND s.politician_id IN (${members.map(quote).join(', ')});
${changed(members.length, 'totals')}`]),
  };
}

export interface RepairOptions {
  client: Client;
  rollCallId: string;
  /** Write the two files into `folder`. Without it this is a look. */
  sql: boolean;
  folder?: string;
  fetcher?: typeof fetch;
  log?: (line: string) => void;
}

/** Writes nothing to the database. Returns the process exit code: 0 when done, 1 when it refused. */
export async function repairSpeakerBallot({ client, rollCallId: id, sql, folder = '.', fetcher = fetch, log = console.log }: RepairOptions): Promise<number> {
  log(`Speaker ballot ${id}: ${sql ? 'the files to repair it' : 'a look'}\n`);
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
  if (!hasColumn) {
    log('votes.candidate does not exist yet. Apply 20261226110000_named_ballots.sql first.');
    if (sql) {
      log('REFUSED: no file was written.');
      return 1;
    }
  }
  if (!sql) {
    log(`${ballot.updates.length} votes and ${totals.updates.length} members' totals would change. This was a look. Nothing was written.`);
    log(`For the files that change them: ${COMMAND} --sql ${id}${id === APPROVED ? '' : ' --also-approved'}`);
    return 0;
  }
  const { repair, undo } = repairSql(official, congress, ballot, totals);
  const files = { repair: resolve(folder, `speaker-repair-${id}.sql`), undo: resolve(folder, `speaker-undo-${id}.sql`) };
  // Never over a file that is there: after the repair, that undo is the only way back.
  writeFileSync(files.undo, undo, { flag: 'wx' });
  writeFileSync(files.repair, repair, { flag: 'wx' });
  log(`Written, and nothing in the database: ${files.repair}`);
  log(`The way back, keep it:                ${files.undo}`);
  log(`Apply: supabase db query --linked -f ${files.repair}`);
  log('Then run this script again: it must find nothing to do.');
  return 0;
}

export type Request = { mode: 'official' | 'look' | 'sql'; rollCallId: string };

/** Reads the command line. Anything unclear is an error, never a guess. */
export function parseArgs(argv: string[]): Request | { error: string } {
  const flags = argv.filter((a) => a.startsWith('-'));
  const ids = argv.filter((a) => !a.startsWith('-')).map((a) => a.toLowerCase());
  const unknown = flags.find((f) => !['--sql', '--official', '--also-approved'].includes(f));
  if (unknown) return { error: `Unknown option ${unknown}.` };
  if (ids.length > 1) return { error: 'One roll call at a time.' };
  const has = (flag: string) => flags.includes(flag);
  if (has('--sql') && has('--official')) return { error: 'Use --sql or --official, not both.' };
  const mode = has('--sql') ? 'sql' : has('--official') ? 'official' : 'look';
  if (!ids.length && mode !== 'look') return { error: `--${mode} needs the roll call (--${mode} ${APPROVED}).` };
  const rollCallId = ids[0] ?? APPROVED;
  if (!clerkXmlUrl(rollCallId)) return { error: `"${rollCallId}" is not a House roll call id such as ${APPROVED}.` };
  if (mode === 'sql' && rollCallId !== APPROVED && !has('--also-approved')) {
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
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) {
    console.error(`Missing SUPABASE_URL (or VITE_SUPABASE_URL) or a key that can read. Put them in .env and run ${COMMAND}. With --official <roll call id> no database is needed.`);
    return 1;
  }
  return repairSpeakerBallot({
    client: createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } }),
    rollCallId,
    sql: mode === 'sql',
  });
}

if (process.argv[1]?.endsWith('repairSpeakerBallots.ts')) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
