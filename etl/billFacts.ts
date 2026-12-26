#!/usr/bin/env npx tsx
/**
 * Keeps the facts of every bill of this Congress right: its title, the day it was
 * introduced, its policy area, its stage, its sponsor and cosponsors, and the
 * committees it went to.
 *
 * They come from Congress's own bulk files (sources/billStatusFiles.ts), but for
 * two that change and that the files can have wrong for months: the title and the
 * stage come from Congress.gov's own list of the day (listBills in
 * extractIntroducedBills.ts). Only a law is known by its number in the files. This
 * step reads the eight files one after another,
 * compares them with the database and writes only what differs. It fills gaps and
 * corrects, and it never puts nothing in the place of a fact: what the files do not
 * have stays as it is. A cosponsor or a committee is taken out when Congress.gov,
 * asked in the same night, has the same record of the bill, without it too (takeOut).
 *
 * The nightly run (etl/run.ts) does this by itself, for the Congress that sits.
 * What changed since the files saw it comes from the Congress.gov API right after
 * it. The first fill is this file, run by hand. It has no list, so a title or a
 * stage we have waits for the next night:
 *
 *   npx tsx --env-file=.env etl/billFacts.ts                 # look: counts and examples, writes nothing
 *   npx tsx --env-file=.env etl/billFacts.ts --write         # save what will change to a file, then write
 *   npx tsx --env-file=.env etl/billFacts.ts --undo <file>   # put back what that file says
 *
 * Until that fill has run, the nightly run writes nothing: it stops when a night
 * would change far more than usual (reasonToStop).
 *
 * A new Congress starts without files, and the first ones hold few bills. That is
 * no error. In those weeks the last bills of the old Congress become law, so the
 * nightly run goes on with that one too.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
// @ts-ignore -- untyped JS module
import { getSeatedCongress } from '../shared/congressCalendar.js';
// @ts-ignore -- untyped JS module
import { congressFirstDay, washingtonDate } from '../shared/memberService.js';
import { deriveLegislativeStage } from '../shared/legislativeStage.js';
import { dayOf, partOf } from './billRows.js';
import { lookupCommittee } from './data/committees.js';
import type { ListedBills } from './extractIntroducedBills.js';
import { billsIn, fetchBillFile, type BillFacts } from './sources/billStatusFiles.js';
import { BILL_TYPES, chunk, getBillSourceUrl, logger, parseBillId, preferRealTitle, retry, type BillType } from './utils.js';

type Row = Record<string, string | null>;

const KEYS = {
  bills: ['id'],
  bill_cosponsors: ['bill_id', 'bioguide_id'],
  bill_committee_routings: ['bill_id', 'committee_code', 'subcommittee_code'],
};
type Table = keyof typeof KEYS;
const TABLES = Object.keys(KEYS) as Table[];
/** The two that get new rows for a bill, and lose one when Congress corrects its record. */
const GROWING = ['bill_cosponsors', 'bill_committee_routings'] as const;
const FACTS: Record<Table, string[]> = {
  bills: ['title', 'introduced_at', 'policy_area', 'sponsor_bioguide_id', 'sponsor_name', 'sponsor_party', 'sponsor_state', 'legislative_stage'],
  bill_cosponsors: ['cosponsored_at', 'withdrawn_at'],
  bill_committee_routings: ['committee_name', 'subcommittee_name', 'chamber', 'referred_at', 'activity_type'],
};
// The first Congress we keep these facts for. Each one takes about 40 MB, and the database may hold 500.
const FIRST_CONGRESS = 119;
const keyOf = (table: Table, row: Row) => KEYS[table].map((column) => row[column] ?? '').join(' ').trim();

// =============================================================================
// WHAT IS STORED
// =============================================================================

export type Stored = Record<Table, Map<string, Row>> & {
  /** When Congress last changed its record of each bill, in the record that our rows come from (rememberDates). */
  dates: Map<string, number>;
};

const PAGE = 1000;

/** Every row of one Congress. A page starts at the last bill of the page before, whose rows may be split. */
async function readTable(db: SupabaseClient, table: Table, congress: number): Promise<Map<string, Row>> {
  const [bill] = KEYS[table];
  const rows = new Map<string, Row>();
  let from = `${congress}-`;
  for (;;) {
    const before = rows.size;
    const page = await retry(async () => {
      let query = db.from(table).select([...KEYS[table], ...FACTS[table]].join(', ')).gte(bill, from).lt(bill, `${congress + 1}-`);
      for (const column of KEYS[table]) query = query.order(column);
      const { data, error } = await query.limit(PAGE);
      if (error) throw new Error(`${table}: ${error.message}`);
      return data as unknown as Row[];
    });
    for (const row of page) rows.set(keyOf(table, row), row);
    // Until a page brings nothing new, so that no limit on the server ends this early.
    if (rows.size === before) return rows;
    from = page[page.length - 1][bill]!;
  }
}

const datesKey = (congress: number) => `bill_dates_${congress}`;

export async function readDates(db: SupabaseClient, congress: number): Promise<Map<string, number>> {
  return retry(async () => {
    const { data, error } = await db.from('etl_metadata').select('value').eq('key', datesKey(congress)).maybeSingle();
    if (error) throw new Error(`etl_metadata: ${error.message}`);
    return new Map(Object.entries(JSON.parse(data?.value ?? '{}') as Record<string, number>));
  });
}

async function writeDates(db: SupabaseClient, congress: number, dates: ReadonlyMap<string, number>): Promise<void> {
  await retry(async () => {
    const { error } = await db.from('etl_metadata')
      .upsert({ key: datesKey(congress), value: JSON.stringify(Object.fromEntries(dates)), updated_at: new Date().toISOString() }, { onConflict: 'key' });
    if (error) throw new Error(`etl_metadata: ${error.message}`);
  });
}

/**
 * Remembers how new the records are that our rows come from: before the rows are
 * written with `part`, because a run can break off, and without it once all of them
 * are there. A date never goes back.
 */
export async function rememberDates(db: SupabaseClient, congress: number, dates: ReadonlyMap<string, number>, { part = false } = {}): Promise<void> {
  if (!dates.size || congress < FIRST_CONGRESS) return;
  const known = await readDates(db, congress);
  const news = [...dates].map(([id, date]) => [id, part ? partOf(date) : date] as const).filter(([id, date]) => date > (known.get(id) ?? 0));
  if (news.length) await writeDates(db, congress, new Map([...known, ...news]));
}

export async function readStored(db: SupabaseClient, congress: number): Promise<Stored> {
  const [dates, bills, bill_cosponsors, bill_committee_routings] =
    await Promise.all([readDates(db, congress), ...TABLES.map((table) => readTable(db, table, congress))] as const);
  return { dates, bills, bill_cosponsors, bill_committee_routings };
}

// =============================================================================
// WHAT HAS TO CHANGE
// =============================================================================

export interface Change {
  /** The whole row as it should be. */
  row: Row;
  /** As it is stored, or null for a new row. */
  was: Row | null;
}

export interface Plan {
  congress: number;
  /** How many bills each file holds. A type without a file is not in it. */
  files: Map<BillType, number>;
  changes: Record<Table, Change[]>;
  same: Record<Table, number>;
  /** Stored, and not in the files that were read. This step leaves them as they are. */
  unlisted: Record<Table, string[]>;
  /** Bills left out because their XML cannot be read, and why. */
  unreadable: string[];
  /** Every bill in the files, and when Congress last changed the record there (partOf, when that leaves something open). */
  read: Map<string, number>;
  /** Those of them that are left as they are, because our rows come from a newer record, or from this one read whole. */
  older: Set<string>;
  /** The dates of the others, where they are new to us (rememberDates). */
  dates: Map<string, number>;
}

/** The rows one bill should have. A fact the file leaves open is null here. */
function rowsOf(bill: BillFacts, stored: Stored, list?: ListedBills): Record<Table, Row[]> {
  const was = stored.bills.get(bill.id);
  // Without the list nobody can tell whether the file or our row is newer. So ours stays.
  const listed = list?.get(bill.id);
  const stage = bill.legislative_stage === 'enacted' ? 'enacted' : listed ? deriveLegislativeStage(listed.latestAction?.text) : was?.legislative_stage ?? bill.legislative_stage;
  const { cosponsors, routings, updated: _, whole: __, ...facts } = bill;
  return {
    bills: [{
      ...facts,
      title: preferRealTitle(listed ? listed.title?.trim() : was?.title, preferRealTitle(bill.title, was?.title)),
      // 'unknown' says nothing, so it is only for a new bill (as in mergeBillRow, load.ts).
      legislative_stage: stage === 'unknown' && was ? null : stage,
    }],
    bill_cosponsors: cosponsors as unknown as Row[],
    bill_committee_routings: routings as unknown as Row[],
  };
}

function compare(table: Table, row: Row, was: Row | null): Change | null {
  const { guess, ...next } = row as Row & { guess?: Row };
  for (const column of FACTS[table]) next[column] = row[column] ?? was?.[column] ?? guess?.[column] ?? null;
  // Without a day they have not withdrawn, or they signed on again. A list that is not whole does not say (undefined).
  if (table === 'bill_cosponsors' && row.withdrawn_at !== undefined) next.withdrawn_at = row.withdrawn_at;
  return was && FACTS[table].every((column) => next[column] === (was[column] ?? null)) ? null : { row: next, was };
}

/** Reads the files, one after another, and compares each bill with what is stored. Throws when a file cannot be right. */
export async function makePlan(
  stored: Stored,
  congress: number,
  { list, fetchFile = fetch, deadline = Number.POSITIVE_INFINITY }: { list?: ListedBills; fetchFile?: typeof fetch; deadline?: number } = {},
): Promise<Plan> {
  const plan: Plan = {
    congress,
    files: new Map(),
    changes: { bills: [], bill_cosponsors: [], bill_committee_routings: [] },
    same: { bills: 0, bill_cosponsors: 0, bill_committee_routings: 0 },
    unlisted: { bills: [], bill_cosponsors: [], bill_committee_routings: [] },
    unreadable: [],
    read: new Map(),
    older: new Set(),
    dates: new Map(),
  };
  const listed = new Set<string>();
  for (const type of BILL_TYPES) {
    if (Date.now() >= deadline) throw new Error(`the time for this step was over before the file of ${type}`);
    const zip = await fetchBillFile(congress, type, { fetchFile, deadline });
    if (!zip) continue;
    let count = 0;
    let newest = 0;
    const dates = new Map<string, number>();
    try {
      for (const bill of billsIn(zip, congress, type, plan.unreadable)) {
        count += 1;
        newest = Math.max(newest, bill.updated);
        const date = bill.whole ? bill.updated : partOf(bill.updated);
        plan.read.set(bill.id, date);
        // Every change moves a record's date: it did for all 327 bills that changed between the files of December 25
        // and 26, 2026. So an earlier date is an older record, and would put back what has been corrected since.
        // One that lacks something says nothing new either, when we have read the record of that date whole.
        const known = stored.dates.get(bill.id) ?? 0;
        if (bill.updated < known || (bill.updated === known && !bill.whole)) {
          plan.older.add(bill.id);
          continue;
        }
        if (date > known) dates.set(bill.id, date);
        const rows = rowsOf(bill, stored, list);
        for (const table of TABLES) {
          for (const row of rows[table]) {
            const key = keyOf(table, row);
            listed.add(`${table} ${key}`);
            const change = compare(table, row, stored[table].get(key) ?? null);
            if (change) plan.changes[table].push(change);
            else plan.same[table] += 1;
          }
        }
      }
    } catch (error) {
      throw new Error(`BILLSTATUS-${congress}-${type}.zip: ${(error as Error).message}`);
    }
    plan.files.set(type, count);
    // The file was made on the day of its newest record, or later.
    for (const [id, date] of dates) plan.dates.set(id, date < dayOf(newest) ? date : partOf(date));
  }
  for (const table of TABLES) {
    for (const [key, row] of stored[table]) {
      if (!listed.has(`${table} ${key}`) && !plan.older.has(row[KEYS[table][0]]!) && plan.files.has(typeOf(key))) plan.unlisted[table].push(key);
    }
  }
  return plan;
}

const typeOf = (key: string) => key.split('-')[1] as BillType;
const rowsIn = (plan: Plan) => TABLES.reduce((n, table) => n + plan.changes[table].length, 0);

/** How many rows of the plan the database does not have. */
export const leftToDo = (plan: Plan, stored: Stored) =>
  TABLES.reduce((n, table) => n + plan.changes[table].filter(({ row }) => compare(table, row, stored[table].get(keyOf(table, row)) ?? null)).length, 0);

// =============================================================================
// THE BRAKES
// =============================================================================

const DAY_MS = 86_400_000;
// In January 2023 the files of the new Congress were there within eight days.
const NEW_CONGRESS_DAYS = 60;
/** The first weeks: its own files are missing or small, and the last bills of the Congress before become law. */
export const isNewCongress = (congress: number, now: Date) => now.getTime() - Date.parse(congressFirstDay(congress)) <= NEW_CONGRESS_DAYS * DAY_MS;
// A bill is in the files a day or two after it is introduced, at the latest.
const SURELY_LISTED_DAYS = 14;
/**
 * The two busiest weeks of the 119th Congress brought 4,288 bills with something
 * new, 8,988 cosponsors and 1,389 committee actions. A median weekday brings 104,
 * 302 and 51.
 */
const MOST_IN_A_NIGHT: Record<Table, number> = { bills: 5_000, bill_cosponsors: 10_000, bill_committee_routings: 2_000 };
// A bill keeps its sponsor and the day it was introduced, a correction aside.
const MOST_CORRECTIONS = 25;
// Six numbers that were set aside and never used are all we have that the files lack.
const MOST_GONE = 10;
// In two years 27 of 219,004 rows. If the files lack more than this at once, they are wrong and not we.
const MOST_TAKEN_OUT = 50;

/** Why this plan cannot be right, or null. A plan with a reason is never written. */
export function reasonToStop(plan: Plan, stored: Stored, { nightly, now }: { nightly: boolean; now: Date }): string | null {
  const newCongress = isNewCongress(plan.congress, now);
  if (!newCongress) {
    const longAgo = washingtonDate(new Date(now.getTime() - SURELY_LISTED_DAYS * DAY_MS));
    for (const type of BILL_TYPES) {
      if (!plan.files.has(type)) return `BILLSTATUS-${plan.congress}-${type}.zip is not there`;
      const known = [...stored.bills.values()].filter((b) => typeOf(b.id!) === type && b.introduced_at && b.introduced_at < longAgo);
      const gone = known.filter((b) => !plan.read.has(b.id!)).length;
      if (gone > Math.max(MOST_GONE, known.length / 10)) {
        return `BILLSTATUS-${plan.congress}-${type}.zip holds ${plan.files.get(type)} bills and lacks ${gone} of the ${known.length} we have had for two weeks or more`;
      }
    }
  }
  const replaced = (column: string) => plan.changes.bills.filter(({ row, was }) => was?.[column] && was[column] !== row[column]).length;
  if (replaced('sponsor_bioguide_id') > MOST_CORRECTIONS) return `it would give ${replaced('sponsor_bioguide_id')} bills another sponsor`;
  if (nightly && replaced('introduced_at') > MOST_CORRECTIONS) {
    return `it would give ${replaced('introduced_at')} bills another day of introduction; that needs a look first (npx tsx etl/billFacts.ts)`;
  }
  if (nightly && !newCongress) {
    for (const table of TABLES) {
      const n = plan.changes[table].length;
      if (n > MOST_IN_A_NIGHT[table]) {
        return `it would write ${n} rows of ${table} in one night; more than ${MOST_IN_A_NIGHT[table]} needs a look first (npx tsx etl/billFacts.ts)`;
      }
    }
  }
  return null;
}

// =============================================================================
// WRITING
// =============================================================================

const ROWS_PER_WRITE = 500;
const WRITES_AT_ONCE = 4;

/** What a table needs beside its keys and facts. */
function complete(table: Table, row: Row): Row {
  if (table === 'bill_committee_routings') return { ...row, updated_at: new Date().toISOString() };
  if (table === 'bill_cosponsors') return row;
  const { congress, type, number } = parseBillId(row.id)!;
  return { ...row, source_url: getBillSourceUrl(congress, type, number) };
}

/** Writes whole rows, new or stored. Writing the same rows twice changes nothing, so a failed request is tried again. */
async function save(db: SupabaseClient, table: Table, rows: Row[]): Promise<void> {
  for (const group of chunk(chunk(rows, ROWS_PER_WRITE), WRITES_AT_ONCE)) {
    await Promise.all(group.map((batch) => retry(async () => {
      const { error } = await db.from(table).upsert(batch.map((row) => complete(table, row)), { onConflict: KEYS[table].join(',') });
      if (error) throw new Error(`${table}: ${error.message}`);
    })));
  }
}

/** Committees in new rows that our glossary (data/committees.ts) does not know. */
function unknownCodes(plan: Plan): Row[] {
  const codes = new Map<string, Row>();
  for (const { row: { committee_code, subcommittee_code }, was } of plan.changes.bill_committee_routings) {
    if (!was && !lookupCommittee(subcommittee_code ?? committee_code)) codes.set(`${committee_code} ${subcommittee_code}`, { committee_code, subcommittee_code });
  }
  return [...codes.values()];
}

/**
 * Bills before their cosponsors and committees, which point at them. The list of
 * unknown committees comes first: they are known by the new rows of this plan, so
 * a run that broke off after those would never name them. So do the dates.
 */
export async function writePlan(db: SupabaseClient, plan: Plan): Promise<void> {
  const outside = TABLES.flatMap((table) => plan.changes[table].map(({ row }) => row[KEYS[table][0]]!)).find((id) => !id.startsWith(`${plan.congress}-`));
  if (outside) throw new Error(`nothing written: ${outside} is not a bill of Congress ${plan.congress}`);
  await rememberDates(db, plan.congress, plan.dates, { part: true });
  const codes = unknownCodes(plan);
  if (codes.length) {
    const { error } = await db.from('unknown_committee_codes').upsert(codes, { onConflict: 'committee_code,subcommittee_code', ignoreDuplicates: true });
    if (error) throw new Error(`unknown_committee_codes: ${error.message}`);
  }
  for (const table of TABLES) await save(db, table, plan.changes[table].map((c) => c.row));
  try {
    await rememberDates(db, plan.congress, plan.dates);
  } catch (error) {
    // Everything is written. The next run only compares these bills once more.
    logger.warn(`Bill files: ${(error as Error).message}`);
  }
}

const some = (names: string[], most = 5) => `${names.slice(0, most).join(', ')}${names.length > most ? `, and ${names.length - most} more` : ''}`;
const counts = (plan: Plan, table: Table) => {
  const added = plan.changes[table].filter((c) => !c.was).length;
  return `${added} new, ${plan.changes[table].length - added} changed`;
};

/** A stored cosponsor or committee that is not in the bill's record in the files. That record is as new as ours, or newer. */
export interface Missing {
  table: (typeof GROWING)[number];
  row: Row;
  /** When Congress last changed that record. */
  updated: number;
}

/**
 * Takes out a cosponsor or a committee that Congress's record does not have any more. On December 18, 2025 a member
 * signed H.R. 4935 and was entered under another member's name; Congress has corrected that.
 *
 * Either source alone can lack something, and our row can come from a newer record than the one that lacks it: a
 * referral can come out between two requests of one night. So it takes the same record from both, whole each time: the
 * files do not have the row, and neither has what Congress.gov answered in the same night (`rows`, and when it last
 * changed in `dates`). If Congress changed the bill since the files were made, this waits until they have caught up.
 */
export async function takeOut(db: SupabaseClient, missing: Missing[], rows: Record<Missing['table'], object[]>, dates: ReadonlyMap<string, number>): Promise<void> {
  const listed = new Set(GROWING.flatMap((table) => rows[table].map((row) => keyOf(table, row as Row))));
  for (const { table, row, updated } of missing) {
    if (dates.get(row.bill_id!) !== updated || listed.has(keyOf(table, row))) continue;
    // The whole row, so that it can be put back. And before it goes, because the answer to a delete can get lost.
    logger.info(`Taking out of ${table}, because Congress's record does not have it any more: ${JSON.stringify(row)}`);
    await retry(async () => {
      let query = db.from(table).delete();
      for (const column of KEYS[table]) query = row[column] === null ? query.is(column, null) : query.eq(column, row[column]);
      const { error } = await query;
      if (error) throw new Error(`${table}: ${error.message}`);
    });
  }
}

/**
 * The nightly step. Throws when it stops, with nothing written. `inFiles` are the bills
 * it has seen to: all in the files but those we have a newer record of. Congress.gov has
 * to be asked again about the bills in `missing`.
 */
export async function syncBillFacts(
  db: SupabaseClient,
  { congress, list, dryRun = false, now = new Date(), deadline, fetchFile }:
    { congress: number; list?: ListedBills; dryRun?: boolean; now?: Date; deadline?: number; fetchFile?: typeof fetch },
): Promise<{ inFiles: Set<string>; missing: Missing[] }> {
  const stored = await readStored(db, congress);
  const plan = await makePlan(stored, congress, { list, fetchFile, deadline });
  const stop = reasonToStop(plan, stored, { nightly: true, now });
  if (stop) throw new Error(`nothing written: ${stop}`);
  const absent = BILL_TYPES.filter((type) => !plan.files.has(type));
  if (absent.length) logger.info(`Bill files: Congress ${congress} has no file yet for ${absent.join(', ')}`);
  if (!dryRun) await writePlan(db, plan);
  logger.info(
    `Bill files${dryRun ? ' (dry run)' : ''}: ${plan.read.size} bills read. Bills: ${counts(plan, 'bills')}. ` +
    `Cosponsors: ${counts(plan, 'bill_cosponsors')}. Committees: ${counts(plan, 'bill_committee_routings')}`,
  );
  if (plan.unreadable.length) logger.warn(`Bill files: ${plan.unreadable.length} bills cannot be read and stay as they are: ${plan.unreadable.join('; ')}`);
  if (plan.older.size) logger.info(`Bill files: ${plan.older.size} bills stay as they are, because the files have an older record of them than we do: ${some([...plan.older])}`);
  // A bill the files do not have yet, or whose record is not whole or cannot be read, says nothing about its rows.
  let missing: Missing[] = GROWING.flatMap((table) => plan.unlisted[table].map((key) => {
    const row = stored[table].get(key)!;
    return { table, row, updated: plan.read.get(row.bill_id!)! };
  })).filter(({ updated }) => Number.isInteger(updated));
  const names = some(missing.map(({ table, row }) => keyOf(table, row)), 100);
  if (missing.length > MOST_TAKEN_OUT) {
    logger.warn(`Bill files: ${missing.length} cosponsors and committees we have are not in the files. That is too many to be right, so all of them stay: ${names}`);
    missing = [];
  } else if (missing.length) logger.info(`Bill files: ${missing.length} cosponsors and committees we have are not in the files: ${names}`);
  return { inFiles: new Set([...plan.read.keys()].filter((id) => !plan.older.has(id))), missing };
}

// =============================================================================
// BY HAND
// =============================================================================

/** What the plan does, in counts and examples. */
export function reportPlan(plan: Plan, stored: Stored): string {
  const n = (count: number) => count.toLocaleString('en-US');
  const lines = [`Files of Congress ${plan.congress}: ${n(plan.read.size)} bills (${[...plan.files].map(([type, count]) => `${type} ${count}`).join(', ') || 'no file yet'})`];
  const line = (count: number, what: string) => lines.push(`${n(count).padStart(9)}  ${what}`);
  for (const table of TABLES) {
    const changed = plan.changes[table].filter((c) => c.was);
    lines.push('', `${table}: ${n(stored[table].size)} stored`);
    line(plan.changes[table].length - changed.length, 'new');
    line(changed.length, 'changed');
    for (const column of FACTS[table]) {
      const other = changed.filter(({ row, was }) => row[column] !== (was![column] ?? null));
      if (!other.length) continue;
      const corrected = other.filter(({ was }) => was![column]);
      const { row, was } = corrected[0] ?? other[0];
      lines.push(`             ${column}: ${n(other.length - corrected.length)} filled in, ${n(corrected.length)} corrected ` +
        `(${keyOf(table, row)}: ${was![column] ?? 'empty'} -> ${row[column] ?? 'empty'})`);
    }
    line(plan.same[table], 'already right');
    if (plan.unlisted[table].length) line(plan.unlisted[table].length, `not in the files, left as they are: ${some(plan.unlisted[table], 100)}`);
  }
  lines.push('');
  line(unknownCodes(plan).length, 'committees for the list of those without a line in our glossary (unknown_committee_codes)');
  if (plan.unreadable.length) line(plan.unreadable.length, `bills that cannot be read, left as they are: ${plan.unreadable.join('; ')}`);
  if (plan.older.size) line(plan.older.size, `bills with an older record in the files than ours, left as they are: ${some([...plan.older])}`);
  return lines.join('\n');
}

/** What it takes to go back. */
export interface Undo {
  saved_at: string;
  congress: number;
  /** How new the records behind the rows were. */
  dates: Record<string, number>;
  /** Every changed row as it was. */
  was: Record<Table, Row[]>;
  /** The bills that get new rows, and when the newest row before those was added. */
  added: Record<(typeof GROWING)[number], { after: string | null; bills: string[] }>;
}

export async function undoFor(db: SupabaseClient, plan: Plan): Promise<Undo> {
  const was = {} as Undo['was'];
  for (const table of TABLES) was[table] = plan.changes[table].flatMap((c) => (c.was ? [c.was] : []));
  const added = {} as Undo['added'];
  for (const table of GROWING) {
    const { data, error } = await db.from(table).select('created_at').order('created_at', { ascending: false, nullsFirst: false }).limit(1);
    if (error) throw new Error(`${table}: ${error.message}`);
    added[table] = {
      after: (data[0]?.created_at as string | undefined) ?? null,
      bills: [...new Set(plan.changes[table].filter((c) => !c.was).map((c) => c.row.bill_id!))],
    };
  }
  return { saved_at: new Date().toISOString(), congress: plan.congress, dates: Object.fromEntries(await readDates(db, plan.congress)), was, added };
}

/**
 * Takes a fill back: added cosponsors and committees go, and changed rows get
 * their old values. Bills that were missing stay, because votes may point at them,
 * and so do the new lines in the list of committees our glossary does not know.
 */
export async function undo(db: SupabaseClient, { congress, dates, was, added }: Undo): Promise<void> {
  for (const table of GROWING) {
    const { after, bills } = added[table];
    for (const group of chunk(chunk(bills, 100), WRITES_AT_ONCE)) {
      await Promise.all(group.map((ids) => retry(async () => {
        const rows = db.from(table).delete().in('bill_id', ids);
        const { error } = await (after ? rows.gt('created_at', after) : rows);
        if (error) throw new Error(`${table}: ${error.message}`);
      })));
    }
  }
  for (const table of TABLES) await save(db, table, was[table]);
  await writeDates(db, congress, new Map(Object.entries(dates)));
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const after = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const write = args.includes('--write');
  const undoFile = after('--undo');
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || (write || undoFile ? '' : process.env.VITE_SUPABASE_ANON_KEY);
  if (!url || !key) throw new Error(`SUPABASE_URL and ${write || undoFile ? 'SUPABASE_SERVICE_ROLE_KEY' : 'a key that can read'} are required`);
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const now = new Date();

  if (undoFile) {
    const saved = JSON.parse(readFileSync(undoFile, 'utf8')) as Undo;
    await undo(db, saved);
    return console.log(`Put back what was stored on ${saved.saved_at}. Bills that were missing then stay.`);
  }

  const current = getSeatedCongress(now);
  const congress = Number(after('--congress') ?? current);
  if (!(congress >= FIRST_CONGRESS && congress <= current)) throw new Error(`--congress takes a number from ${FIRST_CONGRESS} to ${current}`);
  const stored = await readStored(db, congress);
  const plan = await makePlan(stored, congress);
  console.log(reportPlan(plan, stored));

  const stop = reasonToStop(plan, stored, { nightly: false, now });
  if (stop) throw new Error(`Nothing written: ${stop}.`);
  if (!rowsIn(plan)) return console.log('\nNothing to change.');
  if (!write) return console.log('\nThis was a look. Nothing was written. Add --write to write it.');

  const file = resolve(`bill-facts-undo-${now.toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(await undoFor(db, plan)), { flag: 'wx' });
  console.log(`\nSaved what it takes to undo this: ${file}`);

  await writePlan(db, plan);
  const rest = leftToDo(plan, await readStored(db, congress));
  if (rest) throw new Error(`${rest} rows are not as they should be. Run it again.`);
  console.log(`Written: ${rowsIn(plan).toLocaleString('en-US')} rows, read back and right.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
