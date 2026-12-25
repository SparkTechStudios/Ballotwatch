import { createClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadMembersIndex } from '../../shared/membersIndex.js'
import { latestMemberStats } from '../../shared/latestMemberStats.js'
import { getChamberRoster } from '../../src/services/chamberRoster.js'
import { getLatestBillCongress, getSponsorActivity } from '../../src/services/billsDb.js'

const mocks = vi.hoisted(() => ({ db: null, roster: vi.fn(), terms: vi.fn() }))
vi.mock('../../src/lib/supabase', () => ({ get supabase() { return mocks.db } }))
vi.mock('../../src/services/congress', () => ({ getCongressRoster: mocks.roster }))
vi.mock('../../src/services/memberTerms', () => ({ getMembersByCongress: mocks.terms }))

const before = new Date('2027-01-02T23:00:00Z')
const after = new Date('2027-01-03T12:00:00Z')
const member = { id: 'P000197', name: 'Member', chamber: 'house' }
const other = { id: 'S000148', name: 'Senator', chamber: 'senate' }
const stats119 = { congress: 119, politician_id: member.id, total_votes: 2 }
let tables

function fixtureFetch(input, init) {
  const url = new URL(input)
  const table = url.pathname.split('/').at(-1)
  const params = url.searchParams
  let rows = [...tables[table]]
  for (const [column, filter] of params) {
    const dot = filter.indexOf('.')
    const value = filter.slice(dot + 1)
    switch (filter.slice(0, dot)) {
      case 'eq': rows = rows.filter((row) => String(row[column]) === value); break
      case 'gt': rows = rows.filter((row) => row[column] > Number(value)); break
      case 'lte': rows = rows.filter((row) => row[column] <= Number(value)); break
      case 'gte': rows = rows.filter((row) => row[column] >= value); break
      case 'lt': rows = rows.filter((row) => row[column] < value); break
      case 'not': rows = rows.filter((row) => row[column] != null); break
      case 'is': rows = rows.filter((row) => row[column] == null); break
      case 'like': rows = rows.filter((row) => row[column].startsWith(value.slice(0, -1))); break
    }
  }
  const order = params.get('order')
  if (order?.endsWith('.desc')) {
    const column = order.split('.')[0]
    rows.sort((a, b) => String(b[column]).localeCompare(String(a[column])))
  }
  if (init?.method === 'HEAD') {
    return new Response(null, { headers: { 'Content-Range': `0-0/${rows.length}` } })
  }
  rows = rows.slice(0, Number(params.get('limit') ?? rows.length))
  return Response.json(rows)
}

beforeEach(() => {
  tables = {
    bills: [{ id: '119-hr-1', sponsor_bioguide_id: member.id }],
    politicians: [member, other],
    member_stats: [stats119],
    member_congress_terms: [],
  }
  mocks.db = createClient('https://example.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: fixtureFetch },
  })
  mocks.roster.mockReset().mockResolvedValue([])
  mocks.terms.mockReset().mockImplementation(async (congress) => congress === 119 ? [member] : [])
})

describe('data defaults across the 120th Congress rollover', () => {
  it('keeps bills and sponsor activity on 119 until their respective 120 data arrives', async () => {
    expect(await getLatestBillCongress(before)).toBe(119)
    expect(await getLatestBillCongress(after)).toBe(119)
    expect(await getSponsorActivity(member.id, undefined, after)).toMatchObject({ congress: 119, count: 1 })
    tables.bills.push({ id: '120-hr-1', sponsor_bioguide_id: null })
    expect(await getLatestBillCongress(before)).toBe(119)
    expect(await getLatestBillCongress(after)).toBe(120)
    expect(await getSponsorActivity(member.id, undefined, after)).toMatchObject({ congress: 119, count: 1 })
    tables.bills[1].sponsor_bioguide_id = member.id
    expect(await getSponsorActivity(member.id, undefined, before)).toMatchObject({ congress: 119 })
    expect(await getSponsorActivity(member.id, undefined, after)).toMatchObject({ congress: 120, count: 1 })
    expect(await getSponsorActivity(member.id, 119, after)).toMatchObject({ congress: 119 })
  })

  it('uses the newest Congress with vote stats in the members index and per member', async () => {
    expect(await loadMembersIndex(mocks.db, before)).toMatchObject({ congress: 119, total: 1 })
    expect(await loadMembersIndex(mocks.db, after)).toMatchObject({ congress: 119, total: 1 })
    expect((await latestMemberStats(mocks.db, member.id, '*', after)).data).toEqual(stats119)
    tables.member_stats.push({ congress: 120, politician_id: other.id, total_votes: 1 })
    expect(await loadMembersIndex(mocks.db, before)).toMatchObject({ congress: 119, members: [{ id: member.id }] })
    expect(await loadMembersIndex(mocks.db, after)).toMatchObject({ congress: 120, members: [{ id: other.id }] })
    expect((await latestMemberStats(mocks.db, member.id, '*', after)).data).toEqual(stats119)

    const stats120 = { congress: 120, politician_id: member.id, total_votes: 1 }
    tables.member_stats.push(stats120)
    expect((await latestMemberStats(mocks.db, member.id, '*', before)).data).toEqual(stats119)
    expect((await latestMemberStats(mocks.db, member.id, '*', after)).data).toEqual(stats120)
  })

  it('uses a roster for the selected chamber and preserves explicit 119 links', async () => {
    expect(await getChamberRoster('house', undefined, before)).toEqual({ congress: 119, members: [member] })
    expect(await getChamberRoster('house', undefined, after)).toEqual({ congress: 119, members: [member] })
    mocks.roster.mockResolvedValue([other])
    expect(await getChamberRoster('house', undefined, after)).toMatchObject({ congress: 119 })
    mocks.roster.mockResolvedValue([other, member])
    expect(await getChamberRoster('house', undefined, after)).toEqual({ congress: 120, members: [member] })
    expect(await getChamberRoster('house', 119, after)).toEqual({ congress: 119, members: [member] })
  })

  it('keeps the old Senate on show until nearly all of the new one is known', async () => {
    const senators = (n) => Array.from({ length: n }, (_, i) => ({ bioguide_id: `S${i}`, chamber: 'senate' }))
    const later = new Date('2027-01-04T12:00:00Z')
    let known = 67
    mocks.terms.mockImplementation(async (congress) => senators(congress === 119 ? 106 : known))
    expect(await getChamberRoster('senate', undefined, later)).toEqual({ congress: 119, members: senators(106) })
    mocks.roster.mockResolvedValue(senators(98))
    expect(await getChamberRoster('senate', undefined, later)).toEqual({ congress: 120, members: senators(98) })
    mocks.roster.mockResolvedValue([])
    known = 98
    expect(await getChamberRoster('senate', undefined, later)).toEqual({ congress: 120, members: senators(98) })
  })
})
