#!/usr/bin/env npx tsx
/**
 * Delete the long bill explanations that AI guessed from a title, and keep a copy.
 *
 * From May to August 2026 gpt-4o-mini explained 9,394 bills and was given
 * little more than their titles (prompt_version 2). Since October only
 * explanations written from a bill's official text are shown
 * (shared/billExplainer.js), and nothing of ours reads the old rows. But anyone
 * can read the table with the public key. The owner decided on December 25,
 * 2026 to delete them too, and to keep a copy.
 *
 * With --write it
 *   1. reads the old rows with all their columns, and has the database count them
 *   2. saves them to title-explanations-backup-<time>.json in this folder, and
 *      reads that file back
 *   3. deletes them in one statement, so all of them go or none
 *   4. counts again
 * It touches no other row: the explanations from the text and the official
 * summaries have another model and version.
 *
 * Nothing writes such rows any more, so it refuses any number but EXPECTED.
 * Once they are gone it finds nothing to do.
 *
 * Usage:
 *   npx tsx --env-file=.env etl/deleteTitleExplanations.ts                           # a look: how many, and examples
 *   npx tsx --env-file=.env etl/deleteTitleExplanations.ts --write                   # save the copy, then delete
 *   npx tsx --env-file=.env etl/deleteTitleExplanations.ts --restore <file>          # a look at the way back
 *   npx tsx --env-file=.env etl/deleteTitleExplanations.ts --restore <file> --write  # put the saved rows back
 *
 * Environment: SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.
 * VITE_SUPABASE_ANON_KEY is enough for a look.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseArgs } from './deleteTitleSummaries.js';
import { chunk } from './utils.js';

export const OLD = { model: 'gpt-4o-mini', prompt_version: 2 };
/** Counted on December 25, 2026. The last one was written on August 3. */
export const EXPECTED = 9_394;

const TABLE = 'bill_explanations';
const PAGE = 1000;
const ROWS_PER_INSERT = 500;

export interface OldExplanation {
  bill_key: string;
  model: string;
  prompt_version: number;
  bill_title: string | null;
  explanation: string;
  source_kind: string | null;
  created_at: string;
  [column: string]: unknown;
}

const isOld = (row: OldExplanation) => row?.model === OLD.model && row.prompt_version === OLD.prompt_version && row.source_kind === null && Boolean(row.bill_key && row.explanation);

async function readOld(db: SupabaseClient): Promise<OldExplanation[]> {
  const rows: OldExplanation[] = [];
  for (;;) {
    let page = db.from(TABLE).select('*').eq('model', OLD.model).eq('prompt_version', OLD.prompt_version).is('source_kind', null);
    if (rows.length) page = page.gt('bill_key', rows[rows.length - 1].bill_key);
    const { data, error } = await page.order('bill_key').limit(PAGE);
    if (error) throw new Error(`${TABLE}: ${error.message}`);
    rows.push(...(data as OldExplanation[]));
    if (data.length < PAGE) return rows;
  }
}

async function countOld(db: SupabaseClient): Promise<number> {
  const { count, error } = await db.from(TABLE).select('bill_key', { count: 'exact', head: true }).eq('model', OLD.model).eq('prompt_version', OLD.prompt_version).is('source_kind', null);
  if (error || count == null) throw new Error(`${TABLE}: the old explanations could not be counted${error?.message ? `: ${error.message}` : ''}`);
  return count;
}

/** Writes the copy and reads it back. Never writes over a file that is there. */
function save(rows: OldExplanation[], now: Date, folder: string): string {
  const file = resolve(folder, `title-explanations-backup-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  const text = JSON.stringify({ saved_at: now.toISOString(), explanations: rows });
  writeFileSync(file, text, { flag: 'wx' });
  if (readFileSync(file, 'utf8') !== text || readSaved(file).length !== rows.length) throw new Error(`${file} does not hold all ${rows.length} explanations. Nothing was deleted.`);
  return file;
}

function readSaved(file: string): OldExplanation[] {
  const { explanations } = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(explanations) || !explanations.every(isOld)) throw new Error(`${file} is not a copy this script saved`);
  return explanations;
}

interface Run {
  db: SupabaseClient;
  write: boolean;
  log?: (line: string) => void;
}

/** Returns the process exit code: 0 when done, 1 when it refused or something is left. */
export async function deleteTitleExplanations({ db, write, log = console.log, folder = '.', now = new Date() }: Run & { folder?: string; now?: Date }): Promise<number> {
  const rows = await readOld(db);
  const counted = await countOld(db);
  if (!rows.length && !counted) {
    log('Nothing to do: no explanation guessed from a title is left. Nothing was written.');
    return 0;
  }

  log(`${rows.length} explanations were guessed from a title (${OLD.model}, version ${OLD.prompt_version}).\n`);
  for (const { bill_key, bill_title, explanation } of rows.slice(0, 3)) log(`  ${bill_key}  ${bill_title}\n    ${explanation}\n`);

  if (rows.length !== EXPECTED || counted !== EXPECTED) {
    log(`REFUSED: read ${rows.length} and counted ${counted}, but there were ${EXPECTED} and nothing writes them any more. Find out why before anything is deleted. Nothing was written.`);
    return 1;
  }
  if (!write) {
    log(`This was a look. Nothing was written. With --write these ${rows.length} are saved to a file here and then deleted.`);
    return 0;
  }

  log(`Saved a copy: ${save(rows, now, folder)}`);
  // Compared as text: a JavaScript date would drop the microseconds. A row written since is not in the file.
  const newest = rows.map((r) => r.created_at).sort().at(-1)!;
  const { count, error } = await db.from(TABLE).delete({ count: 'exact' }).eq('model', OLD.model).eq('prompt_version', OLD.prompt_version).is('source_kind', null).lte('created_at', newest);
  if (error) {
    log(`STOPPED: ${error.message}. It is one statement, so all of them are deleted or none. Run the same command again.`);
    return 1;
  }
  const left = await countOld(db);
  log(`Deleted ${count} explanations.`);
  if (left || count !== rows.length) {
    log(`${left} are still there, and ${rows.length} are in the file. Find out why before you run this again.`);
    return 1;
  }
  log('Done: none is left. Keep the file. It is the only copy and the way back.');
  return 0;
}

/** Puts saved rows back, with every column. A row that is there stays as it is. */
export async function restoreTitleExplanations({ db, write, log = console.log, file }: Run & { file: string }): Promise<number> {
  const saved = readSaved(file);
  const missing = async () => {
    const there = new Set((await readOld(db)).map((r) => r.bill_key));
    return saved.filter((r) => !there.has(r.bill_key));
  };
  const rows = await missing();
  log(`${saved.length} explanations in the file. ${rows.length} of them are not in the table now.`);
  if (!rows.length) {
    log('Nothing to do. Nothing was written.');
    return 0;
  }
  if (!write) {
    log(`This was a look. Nothing was written. With --write these ${rows.length} are put back.`);
    return 0;
  }
  for (const group of chunk(rows, ROWS_PER_INSERT)) {
    const { error } = await db.from(TABLE).upsert(group, { onConflict: 'bill_key,model,prompt_version', ignoreDuplicates: true });
    if (error) throw new Error(`${group[0].bill_key} and ${group.length - 1} more: ${error.message}. The rest was not put back. Run the same command again.`);
  }
  const left = await missing();
  log(`Put back ${rows.length - left.length} explanations.`);
  if (left.length) log(`${left.length} are still missing: ${left.slice(0, 5).map((r) => r.bill_key).join(', ')}`);
  return left.length ? 1 : 0;
}

async function main(argv: string[]): Promise<number> {
  const { write, file } = parseArgs(argv);
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || (write ? '' : process.env.VITE_SUPABASE_ANON_KEY);
  if (!url || !key) throw new Error(`SUPABASE_URL and ${write ? 'SUPABASE_SERVICE_ROLE_KEY' : 'a key that can read'} are required. Nothing was written.`);
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return file === null ? deleteTitleExplanations({ db, write }) : restoreTitleExplanations({ db, write, file });
}

if (process.argv[1]?.endsWith('deleteTitleExplanations.ts')) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
