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
/** What a question to the database holds when it fails. */
let broken = ''
const db = createClient('http://database.test', 'key', {
  auth: { persistSession: false, autoRefreshToken: false },
  // The stand-in joins nothing, so the count of cosponsors is taken out of the question.
  global: { fetch: async (input, init) => {
    const url = new URL(String(input))
    if (broken && url.search.includes(broken)) return Response.json({ message: 'statement timeout' }, { status: 500 })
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
    CREATE TABLE politicians (id TEXT PRIMARY KEY, chamber TEXT, name TEXT, party TEXT, state TEXT, district TEXT);
    INSERT INTO politicians (id, chamber) VALUES ('H000001', 'house'), ('H000002', 'house'), ('H000003', 'house'), ('S000001', 'senate'), ('S000002', 'senate');
    CREATE TABLE bills (id TEXT PRIMARY KEY, title TEXT, introduced_at DATE, policy_area TEXT, summary TEXT, source_url TEXT, sponsor_bioguide_id TEXT, sponsor_name TEXT, sponsor_party TEXT, sponsor_state TEXT, legislative_stage TEXT);
    INSERT INTO bills (id, title, introduced_at, policy_area, sponsor_bioguide_id)
      SELECT '119-hr-' || n, 'Bill ' || n, DATE '2025-03-03', CASE WHEN n <= 900 THEN 'Health' ELSE 'Taxation' END,
        CASE WHEN n <= 700 THEN 'H000001' WHEN n <= 1100 THEN 'H000002' ELSE 'H000003' END FROM generate_series(1, 1300) n;
    INSERT INTO bills (id, title, introduced_at, policy_area, sponsor_bioguide_id)
      SELECT '119-sres-' || n, 'Resolution ' || n, DATE '2025-04-04', CASE WHEN n <= 100 THEN 'Congress' END, CASE WHEN n <= 60 THEN 'S000001' ELSE 'S000002' END FROM generate_series(1, 180) n;
    INSERT INTO politicians (id, chamber, name) VALUES ('W000817', 'senate', 'Elizabeth Warren'), ('D000626', 'house', 'Warren Davidson'), ('K000394', 'senate', 'Andy Kim'), ('K000397', 'house', 'Young Kim'),
      ('S001216', 'house', 'Kim Schrier'), ('W000187', 'house', 'Maxine Waters'), ('V000081', 'house', 'Nydia Velázquez'), ('H001072', 'house', 'J. Hill'), ('S000033', 'senate', 'Bernie Sanders'), ('G000553', 'house', 'Al Green'), ('G000590', 'house', 'Mark Green'), ('S000148', 'senate', 'Charles Schumer'),
      ('K000393', 'senate', 'John Kennedy'), ('B001319', 'senate', 'Katie Britt'), ('F000466', 'house', 'Brian Fitzpatrick'), ('C001087', 'house', 'Eric Crawford'), ('H001096', 'house', 'Harriet Hageman'),
      ('C001098', 'senate', 'Ted Cruz'), ('D000594', 'house', 'Monica De La Cruz'), ('H001103', 'house', 'Pablo Hernández');
    INSERT INTO bills (id, title, introduced_at, sponsor_bioguide_id, sponsor_name) VALUES
      ('118-s-1', 'Bank Act', '2023-05-01', 'W000817', 'Sen. Warren, Elizabeth [D-MA]'), ('118-hr-1', 'Money Act', '2023-05-01', 'D000626', 'Rep. Davidson, Warren [R-OH-8]'),
      ('118-hr-2', 'Ports Act', '2023-05-01', 'K000394', 'Rep. Kim, Andy [D-NJ-3]'), ('118-s-2', 'Harbors Act', '2024-12-20', 'K000394', 'Sen. Kim, Andy [D-NJ]'), ('118-hr-3', 'Homes Act', '2023-05-01', 'K000397', 'Rep. Kim, Young [R-CA-40]'),
      ('118-hr-4', 'Vaccines Act', '2023-05-01', 'S001216', 'Rep. Schrier, Kim [D-WA-8]'), ('118-hr-5', 'Housing Act', '2023-05-01', 'W000187', 'Rep. Waters, Maxine [D-CA-43]'), ('118-hr-6', 'Clean Water Act', '2023-05-01', 'V000081', 'Rep. Velázquez, Nydia M. [D-NY-7]'),
      ('118-hr-7', 'Credit Act', '2023-05-01', 'H001072', 'Rep. Hill, J. French [R-AR-2]'), ('118-s-3', 'Medicare for All Act', '2023-05-01', 'S000033', 'Sen. Sanders, Bernard [I-VT]'), ('118-s-4', 'Chips Act', '2023-05-01', 'S000148', 'Sen. Schumer, Charles E. [D-NY]'),
      ('118-hr-8', 'Disaster Act', '2024-02-02', 'G000553', 'Rep. Green, Al [D-TX-9]'), ('118-hr-9', 'Border Act', '2024-02-01', 'G000590', 'Rep. Green, Mark [R-TN-7]'),
      ('118-s-5', 'Flood Act', '2023-05-01', 'K000393', 'Sen. Kennedy, John [R-LA]'), ('118-s-6', 'Phones Act', '2023-05-01', 'B001319', 'Sen. Britt, Katie Boyd [R-AL]'), ('118-hr-13', 'Bridges Act', '2023-05-01', 'F000466', 'Rep. Fitzpatrick, Brian K. [R-PA-1]'),
      ('118-hr-14', 'Rice Act', '2023-05-01', 'C001087', 'Rep. Crawford, Eric A. "Rick" [R-AR-1]'), ('118-hr-15', 'Grazing Act', '2023-05-01', 'H001096', 'Rep. Hageman, Harriet M. [R-WY-At Large]'),
      ('118-s-7', 'Space Act', '2023-05-01', 'C001098', 'Sen. Cruz, Ted [R-TX]'), ('118-hr-16', 'Farms Act', '2023-05-01', 'D000594', 'Rep. De La Cruz, Monica [R-TX-15]'), ('118-hr-17', 'Island Act', '2023-05-01', 'H001103', 'Rescom. Hernández, Pablo Jose [D-PR-At Large]'),
      ('118-hr-10', 'Green Buildings Act', '2023-01-12', 'S001216', 'Rep. Schrier, Kim [D-WA-8]'), ('118-hr-11', 'Green Jobs Act', '2023-01-11', 'S001216', 'Rep. Schrier, Kim [D-WA-8]'), ('118-hr-12', 'Greenways Act', '2023-01-10', 'S001216', 'Rep. Schrier, Kim [D-WA-8]');`)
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

it.each([
  ['Warren', ['118-s-1']], ['elizabeth warren', ['118-s-1']], ['Warren, Elizabeth (D-MA)', ['118-s-1']], ['Rep. Hageman, Harriet M. [R-WY-At Large]', ['118-hr-15']], ['Green (d-tx)', ['118-hr-8']], ['Green [R-TX-9]', []], ['Rep. Green [D-TX-10]', []], ['Al Green D-TX09', ['118-hr-8']],
  ['Cruz [R-TX-15]', ['118-hr-16']], ['Cruz (R-TX)', ['118-hr-16', '118-s-7']], ['Sen. Cruz [R-TX]', ['118-s-7']], ['Rescom. Hernández, Pablo Jose [D-PR-At Large]', ['118-hr-17']], ['Rescom. Hernandez', ['118-hr-17']],
  ['Sen. Warren', ['118-s-1']], ['Rep. Warren', []], ['Warren Davidson', ['118-hr-1']],
  // Andy Kim moved to the Senate. His bills in the House are a representative's.
  ['Kim', ['118-hr-2', '118-hr-3', '118-s-2']], ['Sen. Kim', ['118-s-2']], ['Representative Kim', ['118-hr-2', '118-hr-3']], ['Kim Schrier', ['118-hr-10', '118-hr-11', '118-hr-12', '118-hr-4']],
  // The name we show, a short form of it, the name on the bill, and one without its accent.
  ['Bernie Sanders', ['118-s-3']], ['Leader Chuck Schumer', ['118-s-4']], ['French Hill', ['118-hr-7']], ['velazquez', ['118-hr-6']], ['Al Green', ['118-hr-8']], ['Rick Crawford', ['118-hr-14']], ['Rep. Brian K. Fitzpatrick', ['118-hr-13']],
  // A word is no part of another one, nor of the state.
  ['Ed Kennedy', []], ['Patrick Fitzpatrick', []], ['Al Britt', []], ['Large Hageman', []],
  // Words of a topic are nobody's name.
  ['water', ['118-hr-6']], ['Waters', ['118-hr-5']], ['kim jong un', []], ['sen', []], ['medicare for all', ['118-s-3']],
])('a search for "%s" finds the bills of whoever it names', async (query, ids) => {
  const { searchBillsInDb } = await import('../../src/services/billsDb.js')
  expect((await searchBillsInDb({ query, congress: 118 })).map((b: any) => b.id).sort()).toEqual(ids)
})

it('never lets the bills of a sponsor push out a title', async () => {
  const { searchBillsInDb } = await import('../../src/services/billsDb.js')
  const found = await searchBillsInDb({ query: 'green', congress: 118, limit: 2 })
  expect(found.map((b: any) => b.id)).toEqual(['118-hr-10', '118-hr-11', '118-hr-8', '118-hr-9'])
})

it.each(['sponsor_bioguide_id=in', 'title=ilike'])('shows the titles when only the sponsors fail, and says when it found nothing for that (%s)', async (what) => {
  const { searchBillsInDb } = await import('../../src/services/billsDb.js')
  const search = (query: string) => searchBillsInDb({ query, congress: 118 }).then((bills: any[]) => bills.length, (error: any) => error.message)
  broken = what
  const found = [await search('green'), await search('warren')]
  broken = ''
  expect(found).toEqual(what.startsWith('title') ? ['statement timeout', 'statement timeout'] : [3, 'statement timeout'])
})

it('lists a bill once for a committee, whatever its subcommittees did', async () => {
  site.client = recorder
  const { getAllBillsForCommittee, getBillsForCommittee } = await import('../../src/services/billsDb.js')
  await getBillsForCommittee('HSII00')
  await getAllBillsForCommittee('HSII00')
  expect(asked.filter((a) => a === 'bill_committee_routings is subcommittee_code ')).toHaveLength(2)
})
