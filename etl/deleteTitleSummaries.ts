#!/usr/bin/env npx tsx
/**
 * Delete the bill summaries that AI guessed from a title, and keep a copy.
 *
 * Until 0.16.4 a step of the nightly import asked gpt-4o-mini what a bill does
 * and gave it nothing but the bill's number and title. The answers are in
 * bills.summary. The owner decided on December 25, 2026 to delete them and to
 * keep a copy. Our own code does not give them out any more
 * (api/_lib/billSummary.js), but the table can be read with the public key.
 *
 * With --write it
 *   1. reads every bill that has a summary, and has the database count them
 *   2. saves them to title-summaries-backup-<time>.json in this folder, and
 *      reads that file back
 *   3. empties `summary` in one statement, so all of it happens or none. A row
 *      that changed after step 1 is not in the file, and is left for a second run
 *   4. counts again
 * It writes no other column. The table's own trigger moves `updated_at`, which
 * nothing uses. The column stays: iPhone apps people have installed ask for it.
 *
 * It refuses when the number of summaries is not one that can be true
 * (EXPECTED). Once they are gone it finds nothing to do.
 *
 * Release order: deploy 0.16.4 first, then this, while no "Daily ETL Pipeline"
 * runs. A run that began before the deploy still writes and restores guesses.
 *
 * Usage:
 *   npx tsx --env-file=.env etl/deleteTitleSummaries.ts                           # a look: how many, and examples
 *   npx tsx --env-file=.env etl/deleteTitleSummaries.ts --write                   # save the copy, then delete
 *   npx tsx --env-file=.env etl/deleteTitleSummaries.ts --restore <file>          # a look at the way back
 *   npx tsx --env-file=.env etl/deleteTitleSummaries.ts --restore <file> --write  # put the saved texts back
 *
 * Environment: SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.
 * VITE_SUPABASE_ANON_KEY is enough for a look.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { chunk } from './utils.js';

/** 2,443 on December 25, 2026, and up to 50 more for each run of the old step after that. */
export const EXPECTED = { least: 2_400, most: 3_600 };
/** What such a run can leave behind while this script works. A second run deletes it. */
export const LEFTOVER = 100;

const PAGE = 1000;
const WRITES_AT_ONCE = 10;

export interface SavedSummary {
  id: string;
  title: string;
  summary: string;
  updated_at: string;
}

/** Every bill with a summary. Pages go by id, so a write in between moves no row to another page. */
export async function readSummaries(db: SupabaseClient): Promise<SavedSummary[]> {
  const rows: SavedSummary[] = [];
  for (;;) {
    let page = db.from('bills').select('id, title, summary, updated_at').not('summary', 'is', null);
    if (rows.length) page = page.gt('id', rows[rows.length - 1].id);
    const { data, error } = await page.order('id').limit(PAGE);
    if (error) throw new Error(`bills: ${error.message}`);
    rows.push(...(data as SavedSummary[]));
    if (data.length < PAGE) return rows;
  }
}

async function countSummaries(db: SupabaseClient): Promise<number> {
  const { count, error } = await db.from('bills').select('id', { count: 'exact', head: true }).not('summary', 'is', null);
  if (error || count == null) throw new Error(`bills: the summaries could not be counted${error?.message ? `: ${error.message}` : ''}`);
  return count;
}

/** Writes the copy and reads it back. Never writes over a file that is there. */
function save(rows: SavedSummary[], now: Date, folder: string): string {
  const file = resolve(folder, `title-summaries-backup-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ saved_at: now.toISOString(), bills: rows }), { flag: 'wx' });
  if (readSaved(file).length !== rows.length) throw new Error(`${file} does not hold all ${rows.length} summaries`);
  return file;
}

function readSaved(file: string): SavedSummary[] {
  const { bills } = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(bills) || bills.some((b) => !b?.id || !b.summary)) throw new Error(`${file} is not a copy this script saved`);
  return bills;
}

interface Run {
  db: SupabaseClient;
  write: boolean;
  log?: (line: string) => void;
}

/** Returns the process exit code: 0 when done, 1 when it refused or something is left. */
export async function deleteTitleSummaries({ db, write, log = console.log, folder = '.', now = new Date() }: Run & { folder?: string; now?: Date }): Promise<number> {
  const rows = await readSummaries(db);
  const counted = await countSummaries(db);
  if (!rows.length && !counted) {
    log('Nothing to do: no bill has a summary in the table. Nothing was written.');
    return 0;
  }

  const perCongress = new Map<string, number>();
  for (const { id } of rows) perCongress.set(id.split('-')[0], (perCongress.get(id.split('-')[0]) ?? 0) + 1);
  log(`${rows.length} bills have a summary guessed from the title.`);
  log(`By Congress: ${[...perCongress].sort((a, b) => b[1] - a[1]).map(([congress, n]) => `${congress}: ${n}`).join(', ')}\n`);
  for (const { id, title, summary } of rows.slice(0, 3)) log(`  ${id}  ${title}\n    ${summary}\n`);

  if (rows.length !== counted) {
    log(`REFUSED: read ${rows.length} summaries, but the table counts ${counted}. Is the nightly import running? Nothing was written.`);
    return 1;
  }
  if (rows.length > EXPECTED.most || (rows.length < EXPECTED.least && rows.length > LEFTOVER)) {
    log(`REFUSED: ${rows.length} is not a number that was expected (${EXPECTED.least} to ${EXPECTED.most}, or at most ${LEFTOVER} that a first run left). Find out why before anything is deleted. Nothing was written.`);
    return 1;
  }
  if (!write) {
    log(`This was a look. Nothing was written. With --write these ${rows.length} are saved to a file here and then deleted.`);
    return 0;
  }

  log(`Saved a copy: ${save(rows, now, folder)}`);
  // Compared as text: a JavaScript date would drop the microseconds.
  const newest = rows.map((r) => r.updated_at).sort().at(-1)!;
  const { count, error } = await db.from('bills').update({ summary: null }, { count: 'exact' }).not('summary', 'is', null).lte('updated_at', newest);
  if (error) {
    log(`STOPPED: ${error.message}. It is one statement, so all of them are deleted or none. Run the same command again.`);
    return 1;
  }
  const left = await countSummaries(db);
  log(`Deleted ${count} summaries.`);
  if (left) {
    log(`${left} were written while this ran, and are still there. Run the same command again.`);
    return 1;
  }
  log('Done: no bill has one now. Keep the file. It is the only copy and the way back.');
  return 0;
}

/** Puts saved texts back where a bill has none now. A text that is there stays. */
export async function restoreTitleSummaries({ db, write, log = console.log, file }: Run & { file: string }): Promise<number> {
  const saved = readSaved(file);
  const missing = async () => {
    const there = new Set((await readSummaries(db)).map((r) => r.id));
    return saved.filter((b) => !there.has(b.id));
  };
  const rows = await missing();
  log(`${saved.length} summaries in the file. ${rows.length} of these bills have none in the table now.`);
  if (!rows.length) {
    log('Nothing to do. Nothing was written.');
    return 0;
  }
  if (!write) {
    log(`This was a look. Nothing was written. With --write these ${rows.length} are put back.`);
    return 0;
  }
  let back = 0;
  for (const group of chunk(rows, WRITES_AT_ONCE)) {
    await Promise.all(group.map(async ({ id, summary }) => {
      const { count, error } = await db.from('bills').update({ summary }, { count: 'exact' }).eq('id', id).is('summary', null);
      if (error) throw new Error(`${id}: ${error.message}. The rest was not put back. Run the same command again.`);
      back += count ?? 0;
    }));
  }
  log(`Put back ${back} summaries.`);
  const left = await missing();
  if (left.length) log(`${left.length} are still missing: ${left.slice(0, 5).map((b) => b.id).join(', ')}`);
  return left.length ? 1 : 0;
}

/** Reads the command line. Anything unclear is an error, never a guess. */
export function parseArgs(argv: string[]): { write: boolean; file: string | null } {
  const rest = argv.filter((a) => a !== '--write');
  const file = rest[0] === '--restore' ? rest[1] ?? '' : null;
  if (file === '' || file?.startsWith('-')) throw new Error('--restore needs the file that --write saved. Nothing was written.');
  const extra = rest.slice(file === null ? 0 : 2);
  if (extra.length) throw new Error(`"${extra[0]}" is not something this script knows. Nothing was written.`);
  return { write: argv.includes('--write'), file };
}

async function main(argv: string[]): Promise<number> {
  const { write, file } = parseArgs(argv);
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || (write ? '' : process.env.VITE_SUPABASE_ANON_KEY);
  if (!url || !key) throw new Error(`SUPABASE_URL and ${write ? 'SUPABASE_SERVICE_ROLE_KEY' : 'a key that can read'} are required. Nothing was written.`);
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return file === null ? deleteTitleSummaries({ db, write }) : restoreTitleSummaries({ db, write, file });
}

if (process.argv[1]?.endsWith('deleteTitleSummaries.ts')) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
