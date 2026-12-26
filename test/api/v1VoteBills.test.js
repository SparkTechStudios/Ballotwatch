import { describe, it, expect, vi, beforeEach } from 'vitest'

// A member's vote row often has no bill_id even though its roll call names a
// bill. The REST vote endpoints take the bill from the roll call, as /mcp does.
const db = vi.hoisted(() => ({ tables: {}, calls: [] }))

function query(table) {
  const q = {
    filters: [],
    select() { return q },
    eq(col, val) { q.filters.push(['eq', col, val]); return q },
    in(col, vals) { q.filters.push(['in', col, vals]); return q },
    gte() { return q },
    lte() { return q },
    order() { return q },
    range() { return q },
    maybeSingle() { return Promise.resolve(db.tables[table]?.single ?? { data: null, error: null }) },
    maybeSingle() { return Promise.resolve({ data: { value: '2026-12-06T11:14:21.207Z' }, error: null }) },
    insert() { return { then: (r) => { r({ error: null }); return { catch() {} } } } },
    then(resolve, reject) {
      db.calls.push({ table, filters: q.filters })
      const t = db.tables[table]
      const result = typeof t === 'function' ? t(q.filters) : t
      return Promise.resolve(result ?? { data: [], error: null }).then(resolve, reject)
    },
  }
  return q
}

vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (table) => query(table) } }))

import rollCallHandler from '../../api/v1/votes/[rollCallId].js'
import memberVotesHandler from '../../api/v1/members/[bioguideId]/votes.js'
import listHandler, { withRollCallBills } from '../../api/v1/votes.js'
import { _resetMemory } from '../../api/_lib/rateLimit.js'
import { _resetEtlMetaCache } from '../../api/_lib/etlMeta.js'

const HR3495 = { id: '119-hr-3495', title: 'Direct Seller and Real Estate Agent Harmonization Act', crs_summary: null, policy_area: 'Labor and Employment', source_url: 'https://www.congress.gov/bill/119th-congress/house-bill/3495' }
const HRES1530 = { id: '119-hres-1530', title: 'Rule', crs_summary: null, policy_area: null, source_url: null }
// No summary is on record for either (test/api/billSummaries.test.js covers the ones that have one).
const served = (bill) => ({ ...bill, summary: null, summary_source: null })

function res() {
  const h = new Map()
  return { statusCode: 0, body: '', setHeader: (k, v) => h.set(k.toLowerCase(), v), end(b) { this.body = b || '' }, h }
}
const get = async (handler, url) => {
  const r = res()
  await handler({ method: 'GET', url, headers: { 'x-real-ip': '203.0.113.9' } }, r)
  return { status: r.statusCode, body: JSON.parse(r.body) }
}
const rollCalls = (rows) => (filters) => {
  const ids = filters.find(([op, col]) => op === 'in' && col === 'id')?.[2] || []
  return { data: rows.filter((r) => ids.includes(r.id)), error: null }
}

beforeEach(() => {
  _resetMemory(); _resetEtlMetaCache()
  db.tables = {}
  db.calls = []
})

describe('GET /api/v1/votes/:rollCallId', () => {
  it('takes the bill from the roll call when the vote rows have none', async () => {
    db.tables.votes = { data: [
      { id: 1, politician_id: 'B000490', position: 'Nay', voted_at: '2026-12-03', source_url: null, bill_id: null, politicians: { id: 'B000490' }, bills: null },
      { id: 2, politician_id: 'A000055', position: 'Yea', voted_at: '2026-12-03', source_url: null, bill_id: null, politicians: { id: 'A000055' }, bills: null },
    ], error: null }
    db.tables.roll_calls = rollCalls([{ id: 'house-119-2-339', bill_id: HR3495.id, bills: HR3495 }])
    const { status, body } = await get(rollCallHandler, '/api/v1/votes/house-119-2-339')
    expect(status).toBe(200)
    expect(body.data.bill).toEqual(served(HR3495))
    expect(body.data.summary).toMatchObject({ yea: 1, nay: 1, total: 2 })
  })

  it('keeps the vote rows’ own bill without asking the roll call', async () => {
    db.tables.votes = { data: [{ id: 1, position: 'Yea', voted_at: '2026-09-15', bill_id: HRES1530.id, politicians: {}, bills: HRES1530 }], error: null }
    const { body } = await get(rollCallHandler, '/api/v1/votes/house-119-2-300')
    expect(body.data.bill).toEqual(served(HRES1530))
    expect(db.calls.some((c) => c.table === 'roll_calls')).toBe(false)
  })

  it('leaves bill null for a roll call with no bill (a nomination or procedural vote)', async () => {
    db.tables.votes = { data: [{ id: 1, position: 'Yea', voted_at: '2026-12-02', bill_id: null, politicians: {}, bills: null }], error: null }
    db.tables.roll_calls = rollCalls([])
    const { status, body } = await get(rollCallHandler, '/api/v1/votes/senate-119-2-600')
    expect(status).toBe(200)
    expect(body.data.bill).toBeNull()
  })

  it('answers 500 rather than a silently bill-less record when the roll call read fails', async () => {
    db.tables.votes = { data: [{ id: 1, position: 'Yea', voted_at: '2026-12-03', bill_id: null, politicians: {}, bills: null }], error: null }
    db.tables.roll_calls = { data: null, error: { message: 'boom' } }
    const { status, body } = await get(rollCallHandler, '/api/v1/votes/house-119-2-339')
    expect(status).toBe(500)
    expect(body.error.code).toBe('QUERY_ERROR')
  })
})

describe('GET /api/v1/members/:bioguideId/votes', () => {
  it('fills bill_id and bill from the roll call only where the vote row has none', async () => {
    db.tables.politicians = { single: { data: { id: 'B000490' }, error: null } }
    db.tables.votes = { data: [
      { id: 10, politician_id: 'B000490', bill_id: null, roll_call_id: 'house-119-2-339', position: 'Nay', voted_at: '2026-12-03', source_url: null, bills: null },
      { id: 11, politician_id: 'B000490', bill_id: HRES1530.id, roll_call_id: 'house-119-2-300', position: 'Yea', voted_at: '2026-09-15', source_url: null, bills: HRES1530 },
      { id: 12, politician_id: 'B000490', bill_id: null, roll_call_id: 'house-119-2-338', position: 'Yea', voted_at: '2026-12-03', source_url: null, bills: null },
    ], count: 3, error: null }
    db.tables.roll_calls = rollCalls([{ id: 'house-119-2-339', bill_id: HR3495.id, bills: HR3495 }])
    const { status, body } = await get(memberVotesHandler, '/api/v1/members/B000490/votes')
    expect(status).toBe(200)
    expect(body.data.map((v) => v.bill_id)).toEqual([HR3495.id, HRES1530.id, null])
    expect(body.data[0].bill).toEqual(served(HR3495))
    expect(body.data[1].bill).toEqual(served(HRES1530))
    expect(body.data[2].bill).toBeNull()
    const asked = db.calls.find((c) => c.table === 'roll_calls').filters.find(([op]) => op === 'in')[2]
    expect(asked.sort()).toEqual(['house-119-2-338', 'house-119-2-339'])
  })
})

describe('GET /api/v1/votes', () => {
  it('adds the roll call id and fills only the bill columns the row already has', async () => {
    const rows = [
      { id: 8153690, position: 'Yea', voted_at: '2026-12-03', politician_id: 'A000055', bill_id: null, bill_title: null, bill_summary: null, bill_source_url: null },
      { id: 8000001, position: 'Nay', voted_at: '2026-09-15', politician_id: 'A000055', bill_id: HRES1530.id, bill_title: 'Rule', bill_summary: null, bill_source_url: null },
    ]
    db.tables.votes = (filters) => {
      const ids = filters.find(([op]) => op === 'in')[2]
      const map = { 8153690: 'house-119-2-339', 8000001: 'house-119-2-300' }
      return { data: ids.map((id) => ({ id, roll_call_id: map[id] })), error: null }
    }
    db.tables.roll_calls = rollCalls([{ id: 'house-119-2-339', bill_id: HR3495.id, bills: HR3495 }])
    const out = await withRollCallBills(rows)
    expect(out[0]).toEqual({ ...rows[0], roll_call_id: 'house-119-2-339', bill_id: HR3495.id, bill_title: HR3495.title, bill_source_url: HR3495.source_url })
    expect(out[0]).not.toHaveProperty('bill_crs_summary')
    expect(out[1]).toEqual({ ...rows[1], roll_call_id: 'house-119-2-300' })
  })

  it('serves the filled rows through the endpoint', async () => {
    db.tables.recent_votes_with_details = { data: [{ id: 1, roll_call_id: 'house-119-2-339', bill_id: null, bill_title: null }], count: 1, error: null }
    db.tables.roll_calls = rollCalls([{ id: 'house-119-2-339', bill_id: HR3495.id, bills: HR3495 }])
    const { status, body } = await get(listHandler, '/api/v1/votes?limit=1')
    expect(status).toBe(200)
    expect(body.data[0]).toMatchObject({ roll_call_id: 'house-119-2-339', bill_id: HR3495.id, bill_title: HR3495.title })
    expect(db.calls.some((c) => c.table === 'votes')).toBe(false)
  })
})
