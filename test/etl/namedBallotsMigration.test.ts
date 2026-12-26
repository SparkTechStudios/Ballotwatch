// @vitest-environment node
// Value: protects=the live votes table while the migration runs;
//   fails_when=it drops another check, moves security, grants or views, changes a table it did not expect, or stops half way;
//   why_new=only a real Postgres can show what a migration leaves alone; seam=none, PGlite runs the file itself
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { DATABASE_START, MIGRATION, openDatabase, query, resetTables } from './speakerDatabase'

let db: PGlite
beforeAll(async () => { db = await openDatabase() }, DATABASE_START)
afterAll(() => db.close())
beforeEach(async () => {
  await resetTables(db)
  await db.exec(`
    INSERT INTO politicians VALUES ('A000001', 'A', 'house', 'LA', '1', 'R'), ('A000002', 'B', 'house', 'NY', '2', 'D'), ('A000003', 'C', 'house', 'TX', '3', 'D');
    INSERT INTO votes (politician_id, roll_call_id, position, voted_at, source_url) VALUES
      ('A000001', 'house-119-1-2', 'Not Voting', '2025-01-03', 'u'), ('A000002', 'house-119-1-2', 'Not Voting', '2025-01-03', 'u'),
      ('A000001', 'house-119-1-3', 'Yea', '2025-01-04', 'u'), ('A000002', 'house-119-1-3', 'Nay', '2025-01-04', 'u'), ('A000003', 'house-119-1-3', 'Present', '2025-01-04', 'u');`)
})

/** Everything about the public schema that a migration could move. */
async function snapshot() {
  const names = "SELECT oid FROM pg_class WHERE relnamespace = 'public'::regnamespace"
  return {
    relations: await query(db, `SELECT relname, relkind, relowner::regrole::text AS owner, relrowsecurity, relforcerowsecurity, relacl::text AS grants, reloptions::text AS options FROM pg_class WHERE oid IN (${names}) ORDER BY 1`),
    policies: await query(db, "SELECT * FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname"),
    views: await query(db, "SELECT viewname, viewowner, definition FROM pg_views WHERE schemaname = 'public' ORDER BY 1"),
    constraints: await query(db, `SELECT conrelid::regclass::text AS tab, conname, contype, convalidated, pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid IN (${names}) ORDER BY 1, 2`),
    columns: await query(db, `SELECT attrelid::regclass::text AS tab, attname, format_type(atttypid, atttypmod) AS type, attnotnull, atthasdef, attacl::text AS grants FROM pg_attribute WHERE attrelid IN (${names}) AND attnum > 0 AND NOT attisdropped ORDER BY 1, attnum`),
    rows: await query(db, 'SELECT id, politician_id, roll_call_id, position, voted_at, source_url, bill_id, xmin::text FROM votes ORDER BY id'),
  }
}
const migrate = async () => {
  try { await db.exec(MIGRATION); return 'ok' } catch (error: any) { await db.exec('ROLLBACK'); return String(error.message) }
}
const attempt = (sql: string) => db.exec(sql).then(() => 'ok', (error) => String(error.message))
const insert = (position: string, candidate: string) => attempt(`INSERT INTO votes (politician_id, roll_call_id, position, candidate, voted_at, source_url) VALUES ('A000003', 'house-119-1-2', ${position}, ${candidate}, '2025-01-03', 'u')`)

describe('what the migration changes', () => {
  it('is one column and the check on the four positions. Security, policies, grants, owners, view options, other checks and rows stay', async () => {
    const before = await snapshot()
    expect(await migrate()).toBe('ok')
    const after = await snapshot()

    const { constraints: checksBefore, columns: columnsBefore, ...restBefore } = before
    const { constraints: checksAfter, columns: columnsAfter, ...restAfter } = after
    expect(restAfter).toEqual(restBefore)
    // What that comparison covers, spelled out.
    expect(restAfter.relations.find((r) => r.relname === 'votes')).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true, grants: expect.stringContaining('anon=r/') })
    expect(restAfter.policies.map((p) => p.policyname)).toEqual(['Service writes votes', 'Votes are viewable by everyone'])
    expect(restAfter.relations.find((r) => r.relname === 'politician_vote_summary')).toMatchObject({ owner: 'view_owner', options: '{security_barrier=true,security_invoker=true}' })

    const isOurs = (c: any) => ['votes_position_check', 'votes_candidate_check'].includes(c.conname)
    expect(checksAfter.filter((c) => !isOurs(c))).toEqual(checksBefore.filter((c) => c.conname !== 'vote_words'))
    expect(checksAfter.filter(isOurs).map((c) => c.convalidated)).toEqual([true, true])
    expect(columnsAfter.filter((c) => c.attname !== 'candidate')).toEqual(columnsBefore)
    expect(columnsAfter.find((c) => c.attname === 'candidate')).toEqual({ tab: 'votes', attname: 'candidate', type: 'text', attnotnull: false, atthasdef: false, grants: null })
  })

  it('is nothing at all on a second run', async () => {
    await migrate()
    await db.exec("UPDATE votes SET position = 'Candidate', candidate = 'Emmer' WHERE id = 1")
    const before = await snapshot()
    expect(await migrate()).toBe('ok')
    expect(await snapshot()).toEqual(before)
  })

  it('lets a name in with the position Candidate, and only there; visitors read it and cannot write', async () => {
    await migrate()
    expect(await insert("'Candidate'", 'NULL')).toMatch(/votes_candidate_check/)
    expect(await insert("'Candidate'", "'  '")).toMatch(/votes_candidate_check/)
    expect(await insert("'Yea'", "'Emmer'")).toMatch(/votes_candidate_check/)
    expect(await insert("'Aye'", 'NULL')).toMatch(/votes_position_check/)
    expect(await insert("'Candidate'", "'Johnson (LA)'")).toBe('ok')
    await db.exec('SET ROLE anon')
    const seen = await query(db, "SELECT candidate FROM votes WHERE position = 'Candidate'")
    const write = await attempt("UPDATE votes SET candidate = 'Emmer'")
    await db.exec('RESET ROLE')
    expect(seen).toEqual([{ candidate: 'Johnson (LA)' }])
    expect(write).toMatch(/permission denied/)
  })
})

describe('what stops it, with the table left as it was', () => {
  const replaceCheck = (rule: string) => `ALTER TABLE votes DROP CONSTRAINT vote_words; ALTER TABLE votes ADD CONSTRAINT vote_words ${rule};`
  const FIVE = "CHECK (position IN ('Yea', 'Nay', 'Present', 'Not Voting', 'Candidate'))"
  it.each([
    ['position is not text', 'DROP VIEW recent_votes_with_details, politician_vote_summary; ALTER TABLE votes ALTER COLUMN position TYPE varchar(20)', /votes\.position is character varying\(20\), not text/],
    ['candidate exists with another type', 'ALTER TABLE votes ADD COLUMN candidate INTEGER', /candidate exists already, but not as we need it: integer/],
    ['candidate exists and may not be empty', "ALTER TABLE votes ADD COLUMN candidate TEXT NOT NULL DEFAULT ''", /not null: t, default: t/],
    ['a row holds another word', `${replaceCheck("CHECK (position IN ('Yea', 'Nay', 'Present', 'Not Voting')) NOT VALID").replace('; ALTER', "; UPDATE votes SET position = 'Aye' WHERE id = 3; ALTER")}`, /break the new rule: "Aye" with the name ""/],
    ['a plain vote has a name', "ALTER TABLE votes ADD COLUMN candidate TEXT; UPDATE votes SET candidate = 'Emmer' WHERE id = 3", /break the new rule: "Yea" with the name "Emmer"/],
    ['a vote by name has none', `ALTER TABLE votes ADD COLUMN candidate TEXT; ${replaceCheck(FIVE)} UPDATE votes SET position = 'Candidate' WHERE id = 1`, /break the new rule: "Candidate" with the name ""/],
    ['no check lists the positions', 'ALTER TABLE votes DROP CONSTRAINT vote_words', /Expected one check on votes that lists the positions, found 0: none/],
    ['two checks list them', "ALTER TABLE votes ADD CONSTRAINT also_words CHECK (position <> 'Yea' OR bill_id IS NULL)", /found 2: .*also_words/],
    ['the check lists one word more', replaceCheck("CHECK (position IN ('Yea', 'Nay', 'Present', 'Not Voting', 'Paired'))"), /not the one this replaces: vote_words .*Paired/],
    ['the check has our five words but another name', replaceCheck(FIVE), /has our five words but another name: vote_words/],
    ['the check covers more than the position', replaceCheck("CHECK (position IN ('Yea', 'Nay', 'Present', 'Not Voting') AND voted_at > '1789-01-01')"), /not the one this replaces: vote_words .*1789/],
    ['our first name is taken', 'ALTER TABLE votes ADD CONSTRAINT votes_position_check CHECK (length(position) < 50)', /has a name we need: votes_position_check/],
    ['our second name is taken', 'ALTER TABLE votes ADD CONSTRAINT votes_candidate_check CHECK (length(position) < 50)', /has a name we need: votes_candidate_check/],
  ])('%s', async (_name, change, reason) => {
    await db.exec(change)
    const before = await snapshot()
    const message = await migrate()
    expect(message).toMatch(reason)
    expect(message).toMatch(/Nothing was changed\.$/)
    expect(await snapshot()).toEqual(before)
  })
})

it('gives an old table the columns and checks a new install gets from schema.sql', async () => {
  await migrate()
  const migrated = await snapshot()
  const schema = readFileSync(resolve(__dirname, '../../supabase/schema.sql'), 'utf8')
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;')
  await db.exec(schema.slice(0, schema.indexOf('-- 4. BILL ARTICLES TABLE')).replace(/-- =+\s*$/, ''))
  const fresh = await snapshot()
  const rules = (s: typeof fresh) => s.constraints.filter((c) => ['votes_position_check', 'votes_candidate_check'].includes(c.conname))
  expect(rules(fresh)).toHaveLength(2)
  expect(rules(fresh)).toEqual(rules(migrated))
  const column = (s: typeof fresh) => s.columns.find((c) => c.tab === 'votes' && c.attname === 'candidate')
  expect(column(fresh)).toEqual(column(migrated))
  expect(await migrate()).toBe('ok')
  expect(await snapshot()).toEqual(fresh)
})
