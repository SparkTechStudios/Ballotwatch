#!/usr/bin/env npx tsx
/**
 * Delete what AI guessed from a bill's title, and keep a copy. Two things, once each:
 *
 *   summaries     `bills.summary`. Until 0.16.4 a step of the nightly import asked
 *                 gpt-4o-mini what a bill does and gave it only the number and the title.
 *   explanations  the long ones that gpt-4o-mini wrote from May to August 2026 from
 *                 little more than a title (prompt_version 2). Since October only
 *                 explanations written from a bill's official text are shown.
 *
 * Nothing of ours reads either any more, but anyone can read both tables with the
 * public key. The owner decided on December 25, 2026 to delete them and to keep a
 * copy. The column `summary` stays: iPhone apps people have installed ask for it.
 *
 * This script never deletes. With --save it writes two files:
 *   .json  every one of them, read back after it was written
 *   .sql   deletes exactly those, for `supabase db query --linked -f <file>`. It keeps
 *          every other writer out while it runs, compares the table with a fingerprint
 *          of the copy, and stops without a change when one letter or date differs. So
 *          nothing can go that is not in the copy, and either all of them go or none.
 * It writes neither when there are more or fewer than the owner agreed to. With --check,
 * right before the SQL, it reads the copy once more: is it still what the SQL deletes?
 * With --restore --write it puts a copy back. A bill that has another text by then
 * keeps it, and the script says so and fails.
 *
 * Release order: deploy 0.16.4 first, then save and delete while no "Daily ETL
 * Pipeline" runs. A run that began before the deploy still writes guesses.
 *
 * Usage (`summaries` or `explanations`):
 *   npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries                              # a look: how many, and examples
 *   npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries --save <folder> --expect <n>  # the copy, and the SQL
 *   npx tsx etl/deleteTitleGuesses.ts summaries --check <file.json> && supabase db query --linked -f <file.sql>
 *   npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries --restore <file.json> [--write]
 *
 * Environment: SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.
 * VITE_SUPABASE_ANON_KEY is enough for everything but --write.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { chunk } from './utils.js';

type Row = Record<string, any>;

interface Kind {
  table: string;
  key: string;
  columns: string;
  /** How many the owner agreed to, from and to. Any other number is something else. */
  agreed: (now: Date) => [number, number];
  /** Which rows are meant: for the API, and the same in SQL. */
  only: (query: any) => any;
  where: string;
  /** What goes: the key and every value that is lost, in JavaScript and in SQL. */
  held: (row: Row) => Row;
  heldSql: string;
  remove: string;
  /** What may be put back, and how. A text that is there is never written over. */
  isOne: (row: Row) => boolean;
  putBack: (db: SupabaseClient, rows: Row[]) => Promise<void>;
}

/** The columns that no guess fills. A row with one of them is something else. */
const EMPTY = ['key_points', 'source_kind', 'source_label', 'source_date', 'source_url', 'generated_by'];
const OLD = { model: 'gpt-4o-mini', prompt_version: 2 };
const OLD_SQL = `model = '${OLD.model}' and prompt_version = ${OLD.prompt_version} and num_nonnulls(${EMPTY.join(', ')}) = 0`;

/** Counted when December 25, 2026 ended (UTC). Until 0.16.4 is live an import adds up to 50, and there are at most two a day. */
const COUNTED = { at: Date.UTC(2026, 11, 26), summaries: 2443, explanations: 9394 };
const DAY = 24 * 60 * 60 * 1000;

export const KINDS: Record<string, Kind> = {
  summaries: {
    table: 'bills',
    key: 'id',
    columns: 'id, title, summary',
    agreed: (now) => [COUNTED.summaries, COUNTED.summaries + 100 * Math.max(0, Math.ceil((now.getTime() - COUNTED.at) / DAY))],
    only: (query) => query.not('summary', 'is', null),
    where: 'summary is not null',
    held: ({ id, summary }) => ({ id, summary }),
    heldSql: "jsonb_build_object('id', id, 'summary', summary)",
    remove: 'update bills set summary = null where summary is not null',
    isOne: (row) => Boolean(row?.id && typeof row.summary === 'string'),
    async putBack(db, rows) {
      for (const group of chunk(rows, 10)) {
        await Promise.all(group.map(async ({ id, summary }) => {
          const { error } = await db.from('bills').update({ summary }).eq('id', id).is('summary', null);
          if (error) throw new Error(`${id}: ${error.message}. The rest was not put back. Run the same command again.`);
        }));
      }
    },
  },
  explanations: {
    table: 'bill_explanations',
    key: 'bill_key',
    columns: '*',
    agreed: () => [COUNTED.explanations, COUNTED.explanations],
    only: (query) => EMPTY.reduce((q, column) => q.is(column, null), query.eq('model', OLD.model).eq('prompt_version', OLD.prompt_version)),
    where: OLD_SQL,
    // The whole row goes, so the whole row counts, also a column added since.
    held: (row) => row,
    heldSql: 'to_jsonb(bill_explanations)',
    remove: `delete from bill_explanations where ${OLD_SQL}`,
    isOne: (row) => row?.model === OLD.model && row.prompt_version === OLD.prompt_version && EMPTY.every((c) => row[c] === null) && Boolean(row.bill_key && row.explanation) && Array.isArray(row.paragraphs),
    async putBack(db, rows) {
      for (const group of chunk(rows, 500)) {
        const { error } = await db.from('bill_explanations').upsert(group, { onConflict: 'bill_key,model,prompt_version', ignoreDuplicates: true });
        if (error) throw new Error(`${group[0].bill_key} and ${group.length - 1} more: ${error.message}. The rest was not put back. Run the same command again.`);
      }
    },
  },
};

const PAGE = 1000;

/** All of them. Pages go by key, so a write in between moves no row to another page. */
async function read(db: SupabaseClient, kind: Kind): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    let page = kind.only(db.from(kind.table).select(kind.columns));
    if (rows.length) page = page.gt(kind.key, rows[rows.length - 1][kind.key]);
    const { data, error } = await page.order(kind.key).limit(PAGE);
    if (error) throw new Error(`${kind.table}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

/**
 * A value as Postgres prints it in `jsonb`: short names first, a space after each comma
 * and colon. JSON reads in one way only: nothing is not an empty text, and two
 * paragraphs are not one with a line break in it.
 */
export function jsonb(value: any): string {
  if (Array.isArray(value)) return `[${value.map(jsonb).join(', ')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const names = Object.keys(value).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  return `{${names.map((name) => `${JSON.stringify(name)}: ${jsonb(value[name])}`).join(', ')}}`;
}

const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const text = (kind: Kind, row: Row) => jsonb(kind.held(row));

/** "2443 9f86d0…": how many rows, and a hash of the hashes of all of them, sorted, so no order of keys matters. */
export function fingerprint(kind: Kind, rows: Row[]): string {
  return `${rows.length} ${md5(rows.map((row) => md5(text(kind, row))).sort().join(''))}`;
}

/** One block, so one transaction. A write that has begun is waited for, at most ten seconds. */
export function deletion(kind: Kind, rows: Row[], copy: string): string {
  return `-- Deletes exactly the ${rows.length} rows in ${copy}, or nothing.
do $$
declare found text;
begin
  set local lock_timeout = '10s';
  set local timezone = 'UTC'; -- dates as the copy has them
  lock table ${kind.table} in share row exclusive mode;
  select count(*) || ' ' || md5(string_agg(row_hash, '' order by row_hash collate "C"))
    into found from (select md5(${kind.heldSql}::text) as row_hash from ${kind.table} where ${kind.where}) as rows_there;
  if found is distinct from '${fingerprint(kind, rows)}' then
    raise exception 'The table does not hold what the copy holds. Nothing was deleted. In the table: %', coalesce(found, 'none');
  end if;
  ${kind.remove};
end $$;
select count(*) as left_over from ${kind.table} where ${kind.where};
`;
}

function readCopy(kind: Kind, file: string): Row[] {
  const { rows } = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(rows) || !rows.length || !rows.every(kind.isOne)) throw new Error(`${file} is not a copy of these that this script saved`);
  return rows;
}

interface Run {
  db: SupabaseClient;
  name: string;
  log?: (line: string) => void;
}

/** A look, or with `folder` the copy and the SQL. Returns the exit code: 1 when it refused. */
export async function saveGuesses({ db, name, folder, expect, now = new Date(), log = console.log }: Run & { folder?: string; expect?: number; now?: Date }): Promise<number> {
  const kind = KINDS[name];
  const rows = await read(db, kind);
  log(`${rows.length} ${name} guessed from a title.\n`);
  for (const row of rows.slice(0, 3)) log(`  ${row[kind.key]}  ${row.title ?? row.bill_title}\n    ${row.summary ?? row.explanation}\n`);
  if (!folder) {
    log('This was a look. No file was written.');
    return 0;
  }
  const [least, most] = kind.agreed(now);
  if (rows.length !== expect || rows.length < least || rows.length > most) {
    log(`REFUSED: ${expect} were expected, and the owner agreed to ${least === most ? least : `${least} to ${most}`}. Find out why there are ${rows.length} before anything is deleted. No file was written.`);
    return 1;
  }
  const base = join(resolve(folder), `title-${name}-${now.toISOString().replace(/[:.]/g, '-')}`);
  const copy = `${base}.json`;
  // Never over a file that is there, and read only. A copy with a gap would let the gap be deleted.
  writeFileSync(copy, JSON.stringify({ saved_at: now.toISOString(), rows }), { flag: 'wx', mode: 0o444 });
  if (fingerprint(kind, readCopy(kind, copy)) !== fingerprint(kind, rows)) throw new Error(`${copy} does not hold what was read`);
  writeFileSync(`${base}.sql`, deletion(kind, rows, copy), { flag: 'wx' });
  log(`Saved ${copy}\nCopy it to a second place, then delete them with:\n  npx tsx etl/deleteTitleGuesses.ts ${name} --check "${copy}" && supabase db query --linked -f "${base}.sql"\nThe copy is the only way back.`);
  return 0;
}

/** Whether a copy still holds, to the letter, what the SQL saved with it deletes. */
export function checkCopy({ name, file, log = console.log }: { name: string; file: string; log?: (line: string) => void }): number {
  const kind = KINDS[name];
  const rows = readCopy(kind, file);
  if (!readFileSync(file.replace(/\.json$/, '.sql'), 'utf8').includes(`'${fingerprint(kind, rows)}'`)) {
    log(`STOP: ${file} is not what it was when its SQL was written. Do not run that SQL. Save a new copy.`);
    return 1;
  }
  log(`${file} holds the ${rows.length} rows its SQL deletes.`);
  return 0;
}

/** Puts a copy back where nothing is now, then compares every saved row with the table. */
export async function restoreGuesses({ db, name, file, write, log = console.log }: Run & { file: string; write: boolean }): Promise<number> {
  const kind = KINDS[name];
  const saved = readCopy(kind, file);
  const compare = async () => {
    const there = new Map((await read(db, kind)).map((row) => [row[kind.key], row]));
    // The columns the copy has: one that was added to the table since says nothing about them.
    const same = (row: Row) => {
      const now = there.get(row[kind.key])!;
      return text(kind, row) === text(kind, Object.fromEntries(Object.keys(row).map((column) => [column, now[column]])));
    };
    return {
      missing: saved.filter((row) => !there.has(row[kind.key])),
      other: saved.filter((row) => there.has(row[kind.key]) && !same(row)).map((row) => row[kind.key]),
    };
  };
  const before = await compare();
  log(`${saved.length} in the copy, ${before.missing.length} of them not in the table.`);
  if (write) await kind.putBack(db, before.missing);
  const { missing, other } = write ? await compare() : before;
  if (write) log(`Put back ${before.missing.length - missing.length}.`);
  else log('This was a look. Nothing was written.');
  if (other.length) log(`${other.length} have another text in the table, which was left alone: ${other.slice(0, 5).join(', ')}`);
  if (write && missing.length) log(`${missing.length} are still missing: ${missing.slice(0, 5).map((row) => row[kind.key]).join(', ')}`);
  return other.length || (write && missing.length) ? 1 : 0;
}

export interface Options { name: string; folder?: string; expect?: number; file?: string; check?: string; write: boolean }

/** Reads the command line. Anything unclear is an error, never a guess. */
export function parseArgs(argv: string[]): Options {
  const [name, ...rest] = argv;
  if (!KINDS[name]) throw new Error(`Say which: ${Object.keys(KINDS).join(' or ')}. Nothing was written.`);
  const options: Options = { name, write: false };
  while (rest.length) {
    const option = rest.shift()!;
    if (option === '--write') { options.write = true; continue; }
    const value = rest.shift();
    if (!value || value.startsWith('-')) throw new Error(`"${option}" is not something this script knows, or its value is missing. Nothing was written.`);
    if (option === '--save') options.folder = value;
    else if (option === '--restore') options.file = value;
    else if (option === '--check') options.check = value;
    else if (option === '--expect' && /^\d+$/.test(value)) options.expect = Number(value);
    else throw new Error(`"${option} ${value}" is not something this script knows. Nothing was written.`);
  }
  if (options.folder && options.expect === undefined) throw new Error('--save needs --expect and the number a look gave. Nothing was written.');
  if (options.write && !options.file) throw new Error('--write goes with --restore only. This script never deletes. Nothing was written.');
  if ([options.folder, options.file, options.check].filter(Boolean).length > 1) throw new Error('--save, --check or --restore, one at a time. Nothing was written.');
  return options;
}

async function main(argv: string[]): Promise<number> {
  const { name, folder, expect, file, check, write } = parseArgs(argv);
  if (check) return checkCopy({ name, file: check });
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || (write ? '' : process.env.VITE_SUPABASE_ANON_KEY);
  if (!url || !key) throw new Error(`SUPABASE_URL and ${write ? 'SUPABASE_SERVICE_ROLE_KEY' : 'a key that can read'} are required. Nothing was written.`);
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  return file ? restoreGuesses({ db, name, file, write }) : saveGuesses({ db, name, folder, expect });
}

if (process.argv[1]?.endsWith('deleteTitleGuesses.ts')) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
