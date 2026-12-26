// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite'
import { createClient } from '@supabase/supabase-js'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { DATABASE_START, openDatabase, postgrest } from '../etl/speakerDatabase'

// Every bill of this Congress has a sponsor, a date and most a policy area since
// December 2026. Supabase answers with a thousand rows at most, so whatever adds
// these rows up has to ask more than once. Until then GET /api/v1/stats counted
// exactly 1,000 of 4,336 bills by policy area.

let pg: PGlite
const db = createClient('http://database.test', 'key', {
  auth: { persistSession: false, autoRefreshToken: false },
  // The stand-in joins nothing, so the count of cosponsors is taken out of the question.
  global: { fetch: (input, init) => {
    const url = new URL(String(input))
    url.searchParams.set('select', (url.searchParams.get('select') ?? '').replace(/,cosponsors:bill_cosponsors\(count\)/, ''))
    url.searchParams.delete('cosponsors.withdrawn_at')
    return postgrest(pg)(url, init)
  } },
})
const asked: string[] = []
/** Answers a query we only want to look at. */
const recorder = { from: (table: string) => { const q: any = new Proxy({}, { get: (_, op: string) => op === 'then' ? (done: any) => done({ data: [], error: null }) : (...args: any[]) => { asked.push([table, op, ...args].join(' ')); return q } }); return q } }
const site = vi.hoisted(() => ({ client: null as any }))
vi.mock('../../src/lib/supabase', () => ({ get supabase() { return site.client } }))
vi.mock('../../api/_lib/supabase.js', () => ({ get supabaseAdmin() { return site.client } }))
vi.mock('../../api/_lib/auth.js', () => ({ validateApiKey: async () => ({ key: null }) }))
vi.mock('../../api/_lib/usage.js', () => ({ logUsage: () => {} }))
vi.mock('../../api/_lib/etlMeta.js', () => ({ getDataUpdatedAt: async () => null }))

beforeAll(async () => {
  pg = await openDatabase()
  await pg.exec(`
    CREATE TABLE politicians (id TEXT PRIMARY KEY, chamber TEXT);
    INSERT INTO politicians VALUES ('H000001', 'house'), ('H000002', 'house'), ('H000003', 'house'), ('S000001', 'senate'), ('S000002', 'senate');
    CREATE TABLE bills (id TEXT PRIMARY KEY, title TEXT, introduced_at DATE, policy_area TEXT, summary TEXT, source_url TEXT, sponsor_bioguide_id TEXT, sponsor_name TEXT, sponsor_party TEXT, sponsor_state TEXT, legislative_stage TEXT);
    INSERT INTO bills (id, title, introduced_at, policy_area, sponsor_bioguide_id)
      SELECT '119-hr-' || n, 'Bill ' || n, DATE '2025-03-03', CASE WHEN n <= 900 THEN 'Health' ELSE 'Taxation' END,
        CASE WHEN n <= 700 THEN 'H000001' WHEN n <= 1100 THEN 'H000002' ELSE 'H000003' END FROM generate_series(1, 1300) n;
    INSERT INTO bills (id, title, introduced_at, policy_area, sponsor_bioguide_id)
      SELECT '119-sres-' || n, 'Resolution ' || n, DATE '2025-04-04', CASE WHEN n <= 100 THEN 'Congress' END, CASE WHEN n <= 60 THEN 'S000001' ELSE 'S000002' END FROM generate_series(1, 180) n;`)
}, DATABASE_START)
afterAll(async () => { await pg.close() })
beforeEach(() => { site.client = db; asked.length = 0 })

it('counts every bill by policy area', async () => {
  const stats = (await import('../../api/v1/stats.js')).default as any
  const answer: any = { setHeader() {}, end(body: string) { this.body = body } }
  await stats({ method: 'GET', url: '/api/v1/stats?type=bills_by_area', headers: {} }, answer)
  expect(JSON.parse(answer.body).data.areas).toEqual([
    { policy_area: 'Health', bill_count: 900 }, { policy_area: 'Taxation', bill_count: 400 }, { policy_area: 'Congress', bill_count: 100 },
  ])
})

it('compares a member with everybody in the same chamber', async () => {
  const { getSponsorActivity } = await import('../../src/services/billsDb.js')
  expect(await getSponsorActivity('H000003', 119)).toMatchObject({ count: 200, chamber: 'house', chamberMedian: 400 })
  expect(await getSponsorActivity('S000001', 119)).toMatchObject({ count: 60, chamber: 'senate', chamberMedian: 90 })
})

it('pages through bills of one day without repeating or missing any', async () => {
  const { searchBillsInDb } = await import('../../src/services/billsDb.js')
  const seen: string[] = []
  for (let offset = 0; ; offset += 20) {
    const page = await searchBillsInDb({ query: null, congress: 119, billType: 'sres', limit: 20, offset })
    seen.push(...page.map((b: any) => b.id))
    if (page.length < 20) break
  }
  expect(seen).toHaveLength(180)
  expect(new Set(seen).size).toBe(180)
  expect(seen).toEqual([...seen].sort())
})

it('lists a bill once for a committee, whatever its subcommittees did', async () => {
  site.client = recorder
  const { getAllBillsForCommittee, getBillsForCommittee } = await import('../../src/services/billsDb.js')
  await getBillsForCommittee('HSII00')
  await getAllBillsForCommittee('HSII00')
  expect(asked.filter((a) => a === 'bill_committee_routings is subcommittee_code ')).toHaveLength(2)
})
