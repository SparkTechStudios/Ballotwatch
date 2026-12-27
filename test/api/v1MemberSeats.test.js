import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'

// Value: protects=API users from a senator listed in the House, a returning member called gone, and an old office kept past noon on January 3;
//   fails_when=the API repeats politicians' seat, forgets later votes, or lets a copy outlive its Congress;
//   why_new=these answers name a seat only since they say who serves; seam=the tables behind the real handlers
const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))
import one from '../../api/v1/members/[bioguideId].js'
import list from '../../api/v1/members.js'
import stats from '../../api/v1/members/[bioguideId]/stats.js'
import votes from '../../api/v1/members/[bioguideId]/votes.js'
import search from '../../api/v1/search.js'
import { _resetMemory } from '../../api/_lib/rateLimit.js'
import { _resetEtlMetaCache } from '../../api/_lib/etlMeta.js'

const NOON = '2027-01-03T17:00:00Z'
const checked = 'congress_gov+congress_legislators'
const term = (bioguide_id, congress, term_start, term_end, seat = {}) => ({ bioguide_id, congress, term_start, term_end, chamber: 'house', state: 'AL', district: '1', party: 'R', source: checked, ...seat })
// politicians has the seat of the last recorded vote, and no district.
const person = (id, name, chamber, state) => ({ id, name, chamber, state, district: null, party: 'Republican' })
const PEOPLE = [
  person('M001212', 'Barry Moore', 'house', 'AL'), // a senator since noon, without a Senate vote yet
  person('C001054', 'Jerry L. Carl', 'house', 'AL'), // back after two years, and not on the public list yet
  person('B001319', 'Katie Boyd Britt', 'senate', 'AL'),
  person('G000359', 'Lindsey Graham', 'senate', 'SC'),
]
const OLD = [
  term('M001212', 119, '2025-01-03', '2027-01-03'),
  term('C001054', 118, '2023-01-03', '2025-01-03'),
  term('B001319', 119, '2025-01-03', '2027-01-03', { chamber: 'senate', district: null }),
  term('G000359', 119, '2025-01-03', '2026-07-11', { chamber: 'senate', state: 'SC', district: null }),
]
const NEW = [
  term('M001212', 120, '2027-01-03', null, { chamber: 'senate', district: null }),
  term('B001319', 120, '2027-01-03', null, { chamber: 'senate', district: null }),
]

const get = async (handler, url) => {
  const headers = new Map()
  const res = { statusCode: 0, body: '', setHeader: (k, v) => headers.set(k.toLowerCase(), v), end(b) { this.body = b || '' } }
  await handler({ method: 'GET', url, headers: { 'x-real-ip': '203.0.113.9' } }, res)
  return { status: res.statusCode, data: JSON.parse(res.body).data, total: JSON.parse(res.body).pagination?.total, cache: headers.get('cache-control') }
}
const names = ({ data }) => data.map((m) => m.name)

beforeEach(() => {
  db.reset(); _resetMemory(); _resetEtlMetaCache()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T22:00:00Z') })
  db.responses.politicians = tableOf(PEOPLE)
  db.responses.member_congress_terms = tableOf([...OLD, ...NEW])
  db.responses.votes = tableOf([
    { politician_id: 'C001054', voted_at: '2024-12-20' }, { politician_id: 'C001054', voted_at: '2027-01-03' }, { politician_id: 'G000359', voted_at: '2026-07-09' },
  ])
  db.responses.member_stats = tableOf([])
})
afterEach(() => vi.useRealTimers())

describe('a member the API cannot answer for', () => {
  it.each([['one', one, ''], ['stats', stats, '/stats'], ['votes', votes, '/votes']])('is not found when nobody has the id, and an error when the read fails (%s)', async (_, handler, path) => {
    expect((await get(handler, `/api/v1/members/X000000${path}`)).status).toBe(404)
    db.responses.politicians = { data: null, error: { message: 'timeout' } }
    const { status, cache } = await get(handler, `/api/v1/members/B001319${path}`)
    expect(status).toBe(500)
    expect(cache || '').not.toContain('s-maxage')
  })
})

describe('the seat in the API', () => {
  it('is the one a member holds now, in every answer', async () => {
    const moore = { name: 'Barry Moore', chamber: 'senate', state: 'AL', district: null }
    expect((await get(one, '/api/v1/members/M001212')).data).toMatchObject({ ...moore, serving: true, served_until: null })
    expect((await get(stats, '/api/v1/members/M001212/stats')).data.member).toMatchObject(moore)
    expect((await get(search, '/api/v1/search?q=Moore&type=members')).data.members).toEqual([expect.objectContaining({ ...moore, serving: true })])
  })

  it('decides what the filters find', async () => {
    const senate = await get(list, '/api/v1/members?chamber=senate')
    expect([names(senate), senate.total]).toEqual([['Barry Moore', 'Katie Boyd Britt', 'Lindsey Graham'], 3])
    expect(names(await get(list, '/api/v1/members?chamber=house&state=al'))).toEqual(['Jerry L. Carl'])
    expect(names(await get(list, '/api/v1/members?state=AL&chamber=senate&limit=1&offset=1'))).toEqual(['Katie Boyd Britt'])
    expect(names(await get(list, '/api/v1/members?state=SC'))).toEqual(['Lindsey Graham'])
    expect(names(await get(list, '/api/v1/members'))).toHaveLength(4)
    // Not a state: nobody, and its text stays out of the query.
    expect(names(await get(list, '/api/v1/members?state=AL),id.neq.(x'))).toEqual([])
    expect(db.ops('politicians', 'or').flat().join()).not.toContain('NEQ')
  })

  it('is an error, not an old seat, when the dates cannot be read', async () => {
    db.responses.member_congress_terms = { data: null, error: { message: 'connection lost' } }
    for (const [handler, url] of [[list, '/api/v1/members?chamber=house'], [stats, '/api/v1/members/M001212/stats'], [search, '/api/v1/search?q=Moore']]) {
      expect((await get(handler, url)).status).toBe(500)
    }
  })
})

it('makes no claim about somebody who votes again long after they left', async () => {
  expect((await get(one, '/api/v1/members/C001054')).data).toMatchObject({ serving: null, served_until: null })
  expect((await get(one, '/api/v1/members/G000359')).data).toMatchObject({ serving: false, served_until: '2026-07-11' })
})

it('no copy of an answer outlives its Congress', async () => {
  db.responses.member_congress_terms = tableOf(OLD.map((t) => (t.term_end === '2027-01-03' ? { ...t, term_end: null } : t)))
  const at = async (now, slow = 0) => {
    vi.setSystemTime(new Date(now))
    if (slow) db.responses.etl_metadata = () => { vi.setSystemTime(Date.now() + slow); return { data: null } }
    const { data, cache } = await get(one, '/api/v1/members/M001212')
    return [data.serving, cache]
  }
  expect(await at('2026-12-25T15:00:00Z')).toEqual([true, 'public, s-maxage=300, stale-while-revalidate=3600'])
  expect(await at('2027-01-03T16:58:00Z')).toEqual([true, 'public, s-maxage=120, stale-while-revalidate=0'])
  _resetEtlMetaCache()
  expect(await at('2027-01-03T16:59:59.900Z', 200)).toEqual([true, 'public, s-maxage=0, stale-while-revalidate=0'])
  delete db.responses.etl_metadata
  expect(await at(NOON)).toEqual([null, 'public, s-maxage=300, stale-while-revalidate=3600'])
})
