#!/usr/bin/env npx tsx
/**
 * Keeps the dates in member_congress_terms right: since when a member serves,
 * and until when.
 *
 * They come from the public-domain list of members of Congress at
 * https://unitedstates.github.io/congress-legislators/ : one file with the
 * members who sit now, one with everybody before them. One row per member,
 * Congress, chamber and stretch of service:
 *
 *   term_start  the first day of the Congress, or the day the member started
 *   term_end    the day the member left, or the day the Congress closed, once
 *               it has passed. Empty while the member serves.
 *   source      gets the list's name added ("congress_gov+congress_legislators").
 *               The site calls nobody "serving" on an open row without it
 *               (shared/memberService.js).
 *
 * The nightly run (etl/run.ts) looks at the Congress that sits and the one
 * before it. The first fill is this file, run by hand. It only reads:
 *
 *   npx tsx --env-file=.env etl/memberTerms.ts          # look: counts and examples
 *   npx tsx --env-file=.env etl/memberTerms.ts --sql    # and write three files here: the fill, its undo, the table as it was
 *   supabase db query --linked -f member-terms-fill-….sql
 *
 * Until that fill has run, the nightly run writes nothing.
 *
 * What has to change goes to the database as one plan, and the function
 * write_member_terms (migration 20261227100000) applies it whole or not at all.
 * It refuses a list older than the last one written, and rows that somebody
 * else has changed since they were read. It never deletes a row, and a row the
 * list does not know keeps its dates.
 *
 * When a new Congress begins (noon Eastern on January 3 of an odd year) every
 * old term is over, and the list can take hours or days to carry the new ones.
 * A member it still counts as sitting, with no new term yet, keeps an open row
 * in the old Congress. The site reads that as "we cannot say yet": not serving,
 * and not former. The row closes once the list shows the new term, or moves the
 * member to those who left.
 */

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
// @ts-ignore -- untyped JS module
import { getSeatedCongress } from '../shared/congressCalendar.js';
// @ts-ignore -- untyped JS module
import { TERMS_LIST, congressFirstDay, washingtonDate } from '../shared/memberService.js';
import { normalizeParty } from './sources/congressGovMembers.js';
import { logger, retry } from './utils.js';

type Chamber = 'house' | 'senate';

export interface ListTerm {
  chamber: Chamber;
  start: string;
  end: string;
  state: string;
  district: string | null;
  party: string;
}

export interface ListMember {
  id: string;
  name: string;
  /** In the file of members who sit now. */
  sitting: boolean;
  terms: ListTerm[];
}

export interface TermRow {
  bioguide_id: string;
  congress: number;
  chamber: Chamber;
  state: string;
  district: string | null;
  party: string;
  term_start: string;
  term_end: string | null;
  source: string | null;
}

// =============================================================================
// THE LIST
// =============================================================================

const LIST_URL = 'https://unitedstates.github.io/congress-legislators';
const LIST_TIMEOUT_MS = 60_000;
// 537 and 12,234 people in December 2026. Fewer than this is not the whole list.
const FEWEST_SITTING = 500;
const FEWEST_FORMER = 12_000;

/** The oldest Congress the table holds (1973). */
const OLDEST_CONGRESS = 93;

/**
 * First days the list has wrong for members who still sit, checked against
 * official records on December 25, 2026. An entry stops applying once the list
 * says something else.
 */
const FIRST_DAYS: Record<string, { listed: string; served: string }> = {
  // Edward Markey: elected to the 94th Congress on November 2, 1976 (Congressional Directory 1977, Massachusetts).
  M000133: { listed: '1975-01-14', served: '1976-11-02' },
  // Lisa Murkowski: December 20, 2002 (senate.gov/states/AK/senators.htm).
  M001153: { listed: '2003-01-07', served: '2002-12-20' },
  // Ed Case: elected to the 107th Congress on November 30, 2002 (Congressional Directory 2003, Hawaii).
  C001055: { listed: '2003-01-07', served: '2002-11-30' },
};

const isDay = (value: unknown): value is string => /^\d{4}-\d{2}-\d{2}$/.test(String(value));

function toMember(raw: any, sitting: boolean): ListMember | null {
  // New members can be listed for a few days before they have an id.
  const id = raw?.id?.bioguide;
  if (!id) return null;
  if (!Array.isArray(raw.terms) || raw.terms.length === 0) throw new Error(`the list has no terms for ${id}`);
  const terms = raw.terms.map((t: any): ListTerm => {
    if (!isDay(t.start) || !isDay(t.end) || t.end < t.start || !['rep', 'sen'].includes(t.type)) {
      throw new Error(`the list has a term it cannot mean for ${id}: ${t.type} ${t.start} to ${t.end}`);
    }
    const chamber: Chamber = t.type === 'sen' ? 'senate' : 'house';
    return { chamber, start: t.start, end: t.end, state: t.state, district: chamber === 'house' ? String(t.district ?? 0) : null, party: t.party ?? '' };
  }).sort((a: ListTerm, b: ListTerm) => a.start.localeCompare(b.start));
  if (FIRST_DAYS[id]?.listed === terms[0].start) terms[0].start = FIRST_DAYS[id].served;
  return { id, name: raw.name?.official_full ?? `${raw.name?.first ?? ''} ${raw.name?.last ?? ''}`.trim(), sitting, terms };
}

export interface TermsList {
  people: ListMember[];
  /** When this copy was published. An old copy would bring back members who left. */
  published: string;
}

/** Everybody who served since 1973. Throws when the list cannot be read or is not whole. */
export async function readList(fetchList: typeof fetch = fetch): Promise<TermsList> {
  const dates: number[] = [];
  const read = async (file: string, fewest: number) => {
    const people = await retry(async () => {
      const response = await fetchList(`${LIST_URL}/${file}`, { signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      const date = Date.parse(response.headers.get('last-modified') ?? '');
      if (!Number.isFinite(date)) throw new Error(`${file} does not say when it was published`);
      const content = await response.json();
      dates.push(date);
      return content;
    });
    if (!Array.isArray(people) || people.length < fewest) {
      throw new Error(`${file} holds ${Array.isArray(people) ? people.length : 'no list of'} people, expected at least ${fewest}`);
    }
    return people;
  };
  const [sitting, former] = await Promise.all([
    read('legislators-current.json', FEWEST_SITTING),
    read('legislators-historical.json', FEWEST_FORMER),
  ]);
  const people = [...former.map((p) => toMember(p, false)), ...sitting.map((p) => toMember(p, true))]
    .filter((p): p is ListMember => p !== null && p.terms.at(-1)!.end > congressFirstDay(OLDEST_CONGRESS));
  // The two files are published together. A person in both means we read them
  // on either side of an update.
  const seen = new Set<string>();
  for (const p of people) {
    if (seen.has(p.id)) throw new Error(`the list has ${p.id} both as sitting and as former`);
    seen.add(p.id);
  }
  return { people, published: new Date(Math.min(...dates)).toISOString() };
}

// =============================================================================
// WHAT THE TABLE SHOULD SAY
// =============================================================================

// Terms end on January 3 and the next begin when the chambers first meet.
// Since 1973 that pause was never longer than 12 days; the shortest real break
// in anybody's service lasted 220.
const SAME_SERVICE_DAYS = 31;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

/**
 * The day the list has most members of a Congress start: January 3, or the day
 * the chambers first met (January 6, 2009). Members listed from that day
 * served from January 3.
 */
function openingDays(people: ListMember[]): Map<number, string> {
  const starts = new Map<string, number>();
  for (const p of people) for (const t of p.terms) starts.set(t.start, (starts.get(t.start) ?? 0) + 1);
  const opening = new Map<number, { day: string; count: number }>();
  for (const [day, count] of starts) {
    const year = Number(day.slice(0, 4));
    if (year % 2 === 0) continue;
    const congress = (year - 1789) / 2 + 1;
    const after = days(congressFirstDay(congress), day);
    if (after < 0 || after > SAME_SERVICE_DAYS || count < 50) continue;
    if (count > (opening.get(congress)?.count ?? 0)) opening.set(congress, { day, count });
  }
  return new Map([...opening].map(([congress, { day }]) => [congress, day]));
}

type ExpectedRow = Omit<TermRow, 'source'>;

/** The rows one member should have, by the list, in the Congresses that have begun. */
function rowsOf(person: ListMember, opening: Map<number, string>, now: Date): ExpectedRow[] {
  const seated = getSeatedCongress(now);
  const today = washingtonDate(now);
  const stretches: { chamber: Chamber; start: string; end: string; terms: ListTerm[] }[] = [];
  for (const t of person.terms) {
    const before = stretches.filter((s) => s.chamber === t.chamber).at(-1);
    if (before && days(before.end, t.start) <= SAME_SERVICE_DAYS) {
      if (t.end > before.end) before.end = t.end;
      before.terms.push(t);
    } else stretches.push({ chamber: t.chamber, start: t.start, end: t.end, terms: [t] });
  }

  const rows: ExpectedRow[] = [];
  for (const s of stretches) {
    for (let congress = OLDEST_CONGRESS; congress <= seated; congress++) {
      const first = congressFirstDay(congress);
      const next = congressFirstDay(congress + 1);
      if (s.end <= first || s.start >= next) continue;
      const start = s.start > (opening.get(congress) ?? first) ? s.start : first;
      if (start > today) continue;
      let end: string | null = null;
      if (s.end >= next) end = congress < seated ? next : null;
      // On the last day itself only those the list has already moved are gone.
      else if (s.end < today || (s.end === today && !person.sitting)) end = s.end;
      const term = s.terms.filter((t) => t.start < next && t.end > first).at(-1) ?? s.terms[0];
      rows.push({ bioguide_id: person.id, congress, chamber: s.chamber, state: term.state, district: term.district, party: normalizeParty(term.party), term_start: start, term_end: end });
    }
  }
  // Still listed as sitting after their Congress closed, with no new term:
  // the list has not said yet whether they stayed.
  if (person.sitting && !rows.some((r) => r.congress === seated)) {
    for (const r of rows) if (r.congress === seated - 1 && r.term_end === congressFirstDay(seated)) r.term_end = null;
  }
  return rows;
}

// =============================================================================
// WHAT HAS TO CHANGE
// =============================================================================

export interface Change {
  row: TermRow;
  set: Partial<Pick<TermRow, 'term_start' | 'term_end' | 'source'>>;
}

export interface Plan {
  seated: number;
  /** term_start changes. These, and added rows, set off the trigger on `politicians`. */
  moved: Change[];
  added: TermRow[];
  /** Only term_end or source change. */
  dated: Change[];
  /** Rows the list does not know. They keep their dates. */
  unknown: TermRow[];
  /** Of those, open rows the list once stood behind: its name comes off. */
  withdrawn: Change[];
  same: number;
  /** The rows as they are once this is written. */
  after: TermRow[];
}

const listed = (row: TermRow) => String(row.source ?? '').includes(TERMS_LIST);
const withList = (source: string | null) => (source ? `${source}+${TERMS_LIST}` : TERMS_LIST);
const withoutList = (source: string | null) =>
  String(source).split('+').filter((name) => name !== TERMS_LIST).join('+') || 'withdrawn';

export const changesIn = (plan: Plan) => plan.moved.length + plan.added.length + plan.dated.length + plan.withdrawn.length;

/** Compares the table with the list, for Congress `from` up to the one that sits. */
export function planTerms(people: ListMember[], stored: TermRow[], from: number, now: Date): Plan {
  const seated = getSeatedCongress(now);
  const opening = openingDays(people);
  const plan: Plan = { seated, moved: [], added: [], dated: [], unknown: [], withdrawn: [], same: 0, after: [] };

  const key = (r: { bioguide_id: string; congress: number }) => `${r.bioguide_id} ${r.congress}`;
  const expected = new Map<string, ExpectedRow[]>();
  for (const p of people) {
    for (const r of rowsOf(p, opening, now)) {
      if (r.congress >= from) expected.set(key(r), [...(expected.get(key(r)) ?? []), r]);
    }
  }

  const inScope = stored.filter((r) => r.congress >= from && r.congress <= seated);
  // Each row goes with the listed stretch in the same chamber whose start is
  // nearest, the closest pairs first. A stray second row stays without one.
  const pairs = inScope.flatMap((row) => (expected.get(key(row)) ?? [])
    .filter((e) => e.chamber === row.chamber)
    .map((e) => ({ row, e, apart: Math.abs(days(e.term_start, row.term_start)) })))
    .sort((a, b) => a.apart - b.apart);
  const matches = new Map<TermRow, ExpectedRow>();
  const taken = new Set<ExpectedRow>();
  for (const { row, e } of pairs) {
    if (matches.has(row) || taken.has(e)) continue;
    matches.set(row, e);
    taken.add(e);
  }

  for (const row of inScope) {
    const match = matches.get(row);
    if (!match) {
      plan.unknown.push(row);
      if (!row.term_end && listed(row)) plan.withdrawn.push({ row, set: { source: withoutList(row.source) } });
      continue;
    }
    const set: Change['set'] = {};
    if (match.term_start !== row.term_start) set.term_start = match.term_start;
    if (match.term_end !== (row.term_end ?? null)) set.term_end = match.term_end;
    if (!listed(row)) set.source = withList(row.source);
    if (set.term_start) plan.moved.push({ row, set });
    else if (Object.keys(set).length) plan.dated.push({ row, set });
    else plan.same += 1;
  }
  for (const rows of expected.values()) {
    for (const r of rows) if (!taken.has(r)) plan.added.push({ ...r, source: TERMS_LIST });
  }
  const sets = new Map([...plan.moved, ...plan.dated, ...plan.withdrawn].map((c) => [c.row, c.set]));
  plan.after = [...inScope.map((row) => ({ ...row, ...sets.get(row) })), ...plan.added];
  return plan;
}

// =============================================================================
// THE BRAKES
// =============================================================================

// Since 1973 at most 24 members left inside one Congress, and at most 6 within
// any 30 days. At the turn of a Congress at most 119 left; in January 2027 it
// will be about 138.
const MOST_LEAVING_NIGHTLY = 12;
const MOST_LEAVING_IN_A_CONGRESS = 40;
const MOST_LEAVING_AT_THE_TURN = 250;
// A term the list ended opens again only when it corrects a mistake, and its
// name comes off a sitting member only when it takes an entry back. Many at
// once are an old or broken copy.
const MOST_REOPENED = 2;
const MOST_UNKNOWN_SITTING = 5;
// A normal night changes a handful of rows. A new Congress changes them all.
const MOST_CHANGES_NIGHTLY = 60;
const NEW_CONGRESS_DAYS = 60;

/** Why this plan cannot be right, or null. A plan with a reason is never written. */
export function reasonToStop(plan: Plan, { nightly, now }: { nightly: boolean; now: Date }): string | null {
  const changed = [...plan.moved, ...plan.dated];
  const leftEarly = new Map<number, number>();
  const leftAtTurn = new Map<number, number>();
  for (const { row, set } of changed) {
    if (row.term_end || !set.term_end) continue;
    const turn = set.term_end === congressFirstDay(row.congress + 1);
    // A move to the other chamber, or on to the next Congress, is not leaving,
    // whether this plan writes the new row or an earlier one did.
    const goesOn = plan.after.some((r) => r.bioguide_id === row.bioguide_id && r.congress === (turn ? row.congress + 1 : row.congress)
      && (!r.term_end || r.term_end === congressFirstDay(r.congress + 1)));
    if (goesOn) continue;
    const count = turn ? leftAtTurn : leftEarly;
    count.set(row.congress, (count.get(row.congress) ?? 0) + 1);
  }
  const most = nightly ? MOST_LEAVING_NIGHTLY : MOST_LEAVING_IN_A_CONGRESS;
  for (const [congress, n] of leftEarly) {
    if (n > most) return `it would end the terms of ${n} members in the middle of Congress ${congress}; more than ${most} is not believable`;
  }
  for (const [congress, n] of leftAtTurn) {
    if (n > MOST_LEAVING_AT_THE_TURN) return `it would have ${n} members leave with Congress ${congress}; more than ${MOST_LEAVING_AT_THE_TURN} is not believable`;
  }
  const reopened = changed.filter(({ row, set }) => row.term_end && 'term_end' in set && (!set.term_end || set.term_end > row.term_end)).length;
  if (reopened > MOST_REOPENED) return `it would have ${reopened} members serve again after the day they left; more than ${MOST_REOPENED} is not believable`;
  const unknown = plan.unknown.filter((r) => r.congress === plan.seated && !r.term_end).length;
  if (unknown > MOST_UNKNOWN_SITTING) return `it does not know ${unknown} members of Congress ${plan.seated} who have no end; more than ${MOST_UNKNOWN_SITTING} is not believable`;
  const newCongress = days(congressFirstDay(plan.seated), washingtonDate(now)) <= NEW_CONGRESS_DAYS;
  if (nightly && !newCongress && changesIn(plan) > MOST_CHANGES_NIGHTLY) {
    return `it would change ${changesIn(plan)} rows in one night; more than ${MOST_CHANGES_NIGHTLY} needs a look first (npx tsx etl/memberTerms.ts)`;
  }
  return null;
}

// =============================================================================
// READING AND WRITING
// =============================================================================

const TABLE = 'member_congress_terms';
const PAGE = 1000;

export async function readTerms(db: SupabaseClient, from: number): Promise<TermRow[]> {
  const rows: TermRow[] = [];
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await db.from(TABLE).select('*').gte('congress', from)
      .order('congress').order('bioguide_id').order('term_start').range(at, at + PAGE - 1);
    if (error) throw new Error(`${TABLE}: ${error.message}`);
    rows.push(...(data as TermRow[]));
    if (data.length < PAGE) return rows;
  }
}

/** The plan as write_member_terms takes it. Rows that change alike share an entry. */
export function planForDatabase(plan: Plan, published: string) {
  const alike = new Map<string, { was: Partial<TermRow>; set: Change['set']; ids: string[] }>();
  for (const { row, set } of [...plan.moved, ...plan.dated, ...plan.withdrawn]) {
    const { congress, chamber, term_start, term_end, source } = row;
    const was = { congress, chamber, term_start, term_end: term_end ?? null, source };
    const key = JSON.stringify([was, set]);
    const entry = alike.get(key) ?? { was, set, ids: [] as string[] };
    entry.ids.push(row.bioguide_id);
    alike.set(key, entry);
  }
  return { list_date: published, change: [...alike.values()], add: plan.added };
}

/**
 * Takes the first fill back, and everything the nightly run added to it: every
 * row that was there before began on the first day of its Congress and had no
 * end. After it the nightly run leaves the table alone again.
 */
export const UNDO_SQL = `-- ${TABLE}: takes the first fill back. All of it or nothing.
DO $do$
DECLARE
  filled TIMESTAMPTZ := (SELECT value::timestamptz FROM public.etl_metadata WHERE key = 'member_terms_first_fill');
BEGIN
  IF filled IS NULL THEN
    RAISE EXCEPTION 'The first fill has not run. Nothing was changed.';
  END IF;
  PERFORM set_config('lock_timeout', '10s', true);
  LOCK TABLE public.${TABLE} IN SHARE ROW EXCLUSIVE MODE;
  PERFORM set_config('ballotwatch.writing_member_terms', 'on', true);
  DELETE FROM public.${TABLE} WHERE created_at >= filled AND (source LIKE '%${TERMS_LIST}' OR source LIKE 'withdrawn%');
  UPDATE public.${TABLE}
     SET term_start = make_date(1789 + (congress - 1) * 2, 1, 3), term_end = NULL, source = replace(source, '+${TERMS_LIST}', ''), updated_at = now()
   WHERE created_at < filled AND (term_end IS NOT NULL OR source LIKE '%+${TERMS_LIST}' OR term_start <> make_date(1789 + (congress - 1) * 2, 1, 3));
  DELETE FROM public.etl_metadata WHERE key IN ('member_terms_list', 'member_terms_first_fill');
END
$do$;
`;

const describe = (row: TermRow) => `${row.bioguide_id} ${row.congress} ${row.chamber}`;

/** The nightly step: the Congress that sits and the one before it. Throws when it stops. */
export async function syncMemberTerms(
  db: SupabaseClient,
  { dryRun = false, now = new Date(), fetchList = fetch }: { dryRun?: boolean; now?: Date; fetchList?: typeof fetch } = {},
): Promise<Plan | null> {
  const from = getSeatedCongress(now) - 1;
  const stored = await readTerms(db, from);
  if (!stored.some(listed)) {
    logger.warn('Member terms: nothing written, the first fill has not run yet (npx tsx etl/memberTerms.ts)');
    return null;
  }
  const { people, published } = await readList(fetchList);
  const plan = planTerms(people, stored, from, now);
  const stop = reasonToStop(plan, { nightly: true, now });
  if (stop) throw new Error(`nothing written: ${stop}`);
  if (!dryRun && changesIn(plan)) {
    const { data, error } = await db.rpc('write_member_terms', { plan: planForDatabase(plan, published) });
    if (error) throw new Error(`nothing written: ${error.message}`);
    if (data !== changesIn(plan)) throw new Error(`${data} rows were written, not ${changesIn(plan)}`);
  }
  logger.info(
    `Member terms${dryRun ? ' (dry run)' : ''}: ${plan.added.length} added, ${plan.moved.length} starts and ${plan.dated.length} other dates changed, ${plan.same} already right`,
  );
  for (const row of plan.added) logger.info(`Member terms: added ${describe(row)} from ${row.term_start}`);
  if (plan.unknown.length) logger.info(`Member terms: not on the list, left as they are: ${plan.unknown.map(describe).join(', ')}`);
  if (plan.withdrawn.length) logger.warn(`Member terms: no longer on the list, so no longer shown as serving: ${plan.withdrawn.map((c) => describe(c.row)).join(', ')}`);
  return plan;
}

// =============================================================================
// THE FIRST FILL, BY HAND
// =============================================================================

/** What the plan does, in counts and examples. */
export function reportPlan(plan: Plan, people: ListMember[]): string {
  const person = new Map(people.map((p) => [p.id, p]));
  const closing = (row: TermRow) => congressFirstDay(row.congress + 1);
  const span = (r: { term_start: string; term_end: string | null }) => `${r.term_start} to ${r.term_end ?? 'now'}`;
  const example = ({ row, set }: Change) =>
    `    ${describe(row)}, ${person.get(row.bioguide_id)?.name ?? 'not on the list'}: ${span(row)} -> ${span({ ...row, ...set })}`;
  const lines: string[] = [];
  const section = (title: string, items: { row: TermRow }[], show: (item: any) => string) => {
    const sitting = items.filter((i) => person.get(i.row.bioguide_id)?.sitting);
    lines.push(`${String(items.length).padStart(7)}  ${title}${items.length ? ` (${sitting.length} for members who sit now)` : ''}`);
    // The newest are the ones a reader can check.
    lines.push(...[...items].sort((a, b) => b.row.congress - a.row.congress).slice(0, 4).map(show));
  };
  const changed = [...plan.moved, ...plan.dated];
  const early = (c: Change) => Boolean(c.set.term_end) && c.set.term_end !== closing(c.row);
  const onTime = (c: Change) => c.set.term_end === closing(c.row);
  const moved = (c: Change) => Boolean(c.set.term_start);
  section('get an end: their Congress closed', changed.filter((c) => onTime(c) && !moved(c)), example);
  section('get an end: the member left before that', changed.filter((c) => early(c) && !moved(c)), example);
  section('get a later start, and an end when their Congress closed', changed.filter((c) => onTime(c) && moved(c)), example);
  section('get a later start, and an earlier end', changed.filter((c) => early(c) && moved(c)), example);
  section('get another start, and no end', changed.filter((c) => moved(c) && !c.set.term_end), example);
  section('lose an end that was wrong', changed.filter((c) => c.set.term_end === null), example);
  section('keep their dates, now checked against the list', changed.filter((c) => !moved(c) && c.set.term_end === undefined), example);
  section('new rows', plan.added.map((row) => ({ row })), ({ row }) => `    ${describe(row)}, ${person.get(row.bioguide_id)?.name}: ${span(row)}`);
  section('rows the list does not know, left as they are', plan.unknown.map((row) => ({ row })), ({ row }) =>
    `    ${describe(row)}, ${person.get(row.bioguide_id)?.name ?? 'not on the list'}: ${span(row)}`);
  if (plan.withdrawn.length) section('of those, no longer marked as checked', plan.withdrawn, example);
  lines.push(`${String(plan.same).padStart(7)}  already right`);
  return lines.join('\n');
}

async function main(): Promise<void> {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and a key that can read are required');
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const now = new Date();

  const [{ people, published }, stored] = await Promise.all([readList(), readTerms(db, 1)]);
  const plan = planTerms(people, stored, OLDEST_CONGRESS, now);
  console.log(`${TABLE}: ${stored.length} rows. The list of ${published}: ${people.filter((p) => p.sitting).length} members who sit now, ${people.filter((p) => !p.sitting).length} who left since 1973.\n`);
  console.log(reportPlan(plan, people));

  const stop = reasonToStop(plan, { nightly: false, now });
  if (stop) throw new Error(`No file was written: ${stop}.`);
  if (!changesIn(plan)) return console.log('\nNothing to change.');
  if (!process.argv.includes('--sql')) return console.log('\nThis was a look. Nothing was written. Add --sql for the files that write it.');

  const save = (name: string, content: string) => {
    const file = resolve(`member-terms-${name}`);
    writeFileSync(file, content, { flag: 'wx' });
    return file;
  };
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const before = save(`before-${stamp}.json`, JSON.stringify({ saved_at: now.toISOString(), [TABLE]: stored }));
  const undo = save(`undo-${stamp}.sql`, UNDO_SQL);
  const fill = save(`fill-${stamp}.sql`, `SELECT public.write_member_terms($plan$${JSON.stringify(planForDatabase(plan, published))}$plan$::jsonb) AS rows_written;\n`);
  console.log(`\nWritten, and nothing in the database: ${fill}\nThe way back, keep it:                ${undo}\nThe table as it was:                  ${before}`);
  console.log(`Apply: supabase db query --linked -f ${fill}   (it says how many rows: ${changesIn(plan)})\nThen run this again: it must find nothing to change.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`\n${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
