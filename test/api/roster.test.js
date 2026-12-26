import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'
import { makeRoster, filler, seedRosterTables } from '../fixtures/roster.js'

const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))

import { getRoster, _resetRosterCache, searchRoster, scoreName, nameTokens, parseMemberQuery, stateCode, partyName, currentCongress } from '../../api/_lib/roster.js'

const POLITICIANS = [
  { id: 'V000137', name: 'J. Vance', chamber: 'senate', state: 'OH', district: null, party: 'Republican' },
  { id: 'M001242', name: 'Bernie Moreno', chamber: 'senate', state: 'OH', district: null, party: 'Republican' },
  { id: 'H001104', name: 'Jon Husted', chamber: 'senate', state: 'OH', district: null, party: 'Republican' },
  { id: 'T000489', name: 'Sylvester Turner', chamber: 'house', state: 'TX', district: null, party: 'Democrat' },
  { id: 'M001245', name: 'Christian Menefee', chamber: 'house', state: 'TX', district: null, party: 'Democrat' },
  // Sworn in mid-Congress: votes, but no term row yet.
  { id: 'G000607', name: 'James Gallagher', chamber: 'house', state: 'CA', district: null, party: 'Republican' },
  { id: 'N000147', name: 'Eleanor Norton', chamber: 'house', state: 'DC', district: null, party: 'Democrat' },
]
const TERMS = [
  { bioguide_id: 'V000137', chamber: 'senate', state: 'OH', district: null, party: 'R' },
  { bioguide_id: 'M001242', chamber: 'senate', state: 'OH', district: null, party: 'R' },
  { bioguide_id: 'H001104', chamber: 'senate', state: 'OH', district: null, party: 'R' },
  { bioguide_id: 'T000489', chamber: 'house', state: 'TX', district: '18', party: 'D' },
  { bioguide_id: 'M001245', chamber: 'house', state: 'TX', district: '18', party: 'D' },
  { bioguide_id: 'N000147', chamber: 'house', state: 'DC', district: '0', party: 'D' },
  // A term with no politicians row.
  { bioguide_id: 'S001150', chamber: 'senate', state: 'CA', district: null, party: 'D' },
]
const SEATED = {
  senate: ['M001242', 'H001104', 'S001150', ...filler('S', 90)],
  house: ['M001245', 'G000607', ...filler('H', 400)],
}

describe('getRoster: who is serving comes from the newest complete roll call', () => {
  beforeEach(() => {
    db.reset()
    _resetRosterCache()
    vi.stubEnv('CONGRESS_API_KEY', 'test-key')
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ member: { terms: [{ chamber: 'House of Representatives', congress: 119, district: 1 }] } }))))
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('fails once when the database fails at once, with no second error left over', async () => {
    const stray = vi.fn()
    process.on('unhandledRejection', stray)
    const from = vi.spyOn(db, 'from').mockReturnValue({}) // no select(): it throws instead of answering
    await expect(getRoster(119)).rejects.toThrow('select is not a function')
    await new Promise((resolve) => setTimeout(resolve, 0))
    from.mockRestore()
    process.off('unhandledRejection', stray)
    expect(stray).not.toHaveBeenCalled()
  })

  it('drops members who left, keeps their replacements, and places a member who has no term row yet', async () => {
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED })
    const roster = await getRoster(119)
    const m = (id) => roster.byId.get(id)

    // Vance and Turner hold a 119th term row with no term_end, but the newest roll calls do not list them.
    expect(m('V000137')).toMatchObject({ serving: false, chamber: 'senate', state: 'OH', party: 'Republican' })
    expect(m('T000489').serving).toBe(false)
    expect(m('M001242').serving).toBe(true)
    expect(m('H001104').serving).toBe(true)
    expect(m('M001245')).toMatchObject({ serving: true, district: '18', party: 'Democrat' })

    // No term row: seated by the roll call, district asked of Congress.gov once.
    expect(m('G000607')).toMatchObject({ serving: true, district: '1' })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(String(fetch.mock.calls[0][0])).toContain('https://api.congress.gov/v3/member/G000607?')

    // Delegates do not vote on the floor: a term in this Congress is the test.
    expect(m('N000147')).toMatchObject({ serving: true, district: '0' })
    // A term without a politicians row is still a citable stub.
    expect(m('S001150')).toMatchObject({ name: 'S001150', serving: true, party: 'Democrat' })
    expect(roster.servingAsOf).toEqual({ house: '2026-11-19', senate: '2026-11-19' })
    expect(db.ops('roll_calls', 'order')).toEqual(Array(2).fill(['order', 'voted_at', { ascending: false }]))
    expect(db.ops('roll_calls', 'limit')).toEqual([['limit', 60], ['limit', 60]])
    for (const chamber of ['house', 'senate']) {
      expect(db.ops('votes', 'eq').map((o) => o[2]).filter((id) => id.startsWith(chamber))).toEqual([
        `${chamber}-119-2-12`, `${chamber}-119-2-5`, `${chamber}-119-2-4`,
      ])
    }
  })

  it('skips a roll call that is still being ingested', async () => {
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED, newestRows: 12 })
    const roster = await getRoster(119)
    expect(roster.byId.get('M001245').serving).toBe(true)
    expect(roster.byId.get('V000137').serving).toBe(false)
    expect(db.ops('votes', 'eq').map((o) => o[2])).toEqual(expect.arrayContaining(['house-119-2-12', 'house-119-2-5']))
  })

  it.each([
    [400, '2026-11-19', true],
    [430, '2026-11-20', false],
  ])('uses the relative completeness of a House roll call with %i rows', async (newestRows, asOf, menefee) => {
    const house = [...filler('H', 430), 'M001245', ...filler('X', 2)]
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: { ...SEATED, house }, newestRows })
    const rollCalls = db.responses.roll_calls
    db.responses.roll_calls = (call) => {
      const { data } = rollCalls(call)
      return { data: data.map((r) => r.id === 'house-119-2-12' ? { ...r, voted_at: '2026-11-20' } : r) }
    }
    const roster = await getRoster(119)
    expect(roster.servingAsOf.house).toBe(asOf)
    expect(roster.byId.get('M001245').serving).toBe(menefee)
  })

  it('falls back to holding a term when no roll call can say', async () => {
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED, noRollCalls: true })
    const roster = await getRoster(119)
    expect(roster.byId.get('V000137').serving).toBe(true)
    expect(roster.byId.get('G000607').serving).toBe(false)
    expect(roster.servingAsOf).toEqual({ house: null, senate: null })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('reads the outgoing Congress in the first days of a new one, and says which', async () => {
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED })
    const terms = db.responses.member_congress_terms
    const rollCalls = db.responses.roll_calls
    // Congress 120 has no terms and no roll calls yet; 119 has both.
    db.responses.member_congress_terms = (call) => (call.ops.some((o) => o[0] === 'eq' && o[2] === 120) ? { data: [] } : terms)
    db.responses.roll_calls = (call) => (call.ops.some((o) => o[0] === 'like' && String(o[2]).includes('-120-')) ? { data: [] } : rollCalls(call))
    const roster = await getRoster(120)
    expect(roster.congress).toBe(119)
    expect(roster.byId.get('M001245').serving).toBe(true)
    expect(roster.byId.get('V000137').serving).toBe(false)
  })

  it.each([true, false, null])('uses the official current flag (%s) for a member omitted from the latest vote, then recent votes if unknown', async (currentMember) => {
    const speaker = { id: 'J000299', name: 'Mike Johnson', chamber: 'house', state: 'LA', district: '4' }
    seedRosterTables(db, { politicians: [...POLITICIANS, speaker], terms: TERMS, seated: SEATED })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ member: { currentMember } }))))
    const votes = db.responses.votes
    db.responses.votes = (call) => {
      const recent = call.ops.find(([op, field]) => op === 'in' && field === 'roll_call_id')
      if (!recent) return votes(call)
      expect(recent[2]).toContain('house-119-2-5')
      return { data: [{ politician_id: speaker.id }] }
    }
    const roster = await getRoster(119)
    expect(roster.byId.get(speaker.id).serving).toBe(currentMember !== false)
    expect(roster.byId.get('T000489').serving).toBe(false)
    expect(roster.byId.get('V000137').serving).toBe(false)
  })

  it('marks the outgoing Senate and delegates as provisional when only the new House has voted', async () => {
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED })
    const rollCalls = db.responses.roll_calls
    db.responses.member_congress_terms = ({ ops }) => ({ data: ops.some(([op,,v]) => op === 'eq' && v === 120) ? [] : TERMS })
    db.responses.roll_calls = (call) => call.ops.some(([op,,v]) => op === 'like' && v === 'senate-120-%') ? { data: [] } : rollCalls(call)
    const roster = await getRoster(120)
    expect(roster.congress).toBe(120)
    expect(roster.carried).toEqual({ house: false, senate: true, delegates: true })
    expect(roster.servingAsOf.senate).toBeNull()
    expect(roster.byId.get('H001104').serving).toBe(true)
    expect(roster.byId.get('S001150').serving).toBe(true)
    expect(roster.byId.get('N000147').serving).toBe(true)
  })

  // Nine states redrew for the 120th Congress, so a number means another place.
  it('keeps the old districts with an old House that is carried over', async () => {
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED })
    const rollCalls = db.responses.roll_calls
    db.responses.member_congress_terms = ({ ops }) => ({ data: ops.some(([op,,v]) => op === 'eq' && v === 120) ? [] : TERMS })
    db.responses.roll_calls = (call) => call.ops.some(([op,,v]) => op === 'like' && v === 'house-120-%') ? { data: [] } : rollCalls(call)
    // Congress.gov knows the new districts already.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ member: { terms: [{ congress: 119, district: 1 }, { congress: 120, district: 9 }] } }))))
    const roster = await getRoster(120)
    expect(roster).toMatchObject({ congress: 120, houseCongress: 119, carried: { house: true } })
    expect(roster.byId.get('M001245')).toMatchObject({ serving: true, district: '18' })
    expect(roster.byId.get('G000607')).toMatchObject({ serving: true, district: '1' })
  })

  it('leaves the district of a new House member unknown while Congress.gov has only the old one', async () => {
    seedRosterTables(db, { politicians: POLITICIANS, terms: [], seated: SEATED })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ member: { terms: [{ congress: 119, district: 18 }], district: 18 } }))))
    const roster = await getRoster(120)
    expect(roster.houseCongress).toBe(120)
    expect(roster.byId.get('M001245')).toMatchObject({ serving: true, district: null })
  })

  it('asks for a district instead of taking a number that does not say which Congress it is from', async () => {
    const politicians = POLITICIANS.map((p) => (p.id === 'M001245' ? { ...p, district: '37' } : p))
    // Some of the new Congress's term rows are in, not this member's.
    seedRosterTables(db, { politicians, terms: TERMS.filter((t) => t.bioguide_id !== 'M001245'), seated: SEATED })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ member: { terms: [{ congress: 119, district: 37 }, { congress: 120, district: 10 }] } }))))
    expect((await getRoster(120)).byId.get('M001245')).toMatchObject({ serving: true, district: '10' })
  })

  it('retains names on the second page of politicians', async () => {
    seedRosterTables(db, { politicians: [], terms: TERMS, seated: SEATED })
    const first = filler('H', 1000).map((id) => ({ id, name: id, chamber: 'house', state: 'CA' }))
    db.responses.politicians = ({ ops }) => ({ data: ops.find(([op]) => op === 'range')[1] === 0 ? first : POLITICIANS })
    const roster = await getRoster(119)
    expect(searchRoster(roster, { query: 'Jon Husted' })[0].member.name).toBe('Jon Husted')
  })

  it('bounds concurrent and total district requests before a new Congress has district data', async () => {
    const ids = filler('H', 430)
    const politicians = ids.map((id) => ({ id, name: id, chamber: 'house', state: 'TX' }))
    seedRosterTables(db, { politicians, terms: [], seated: { house: ids, senate: [] } })
    let active = 0
    let peak = 0
    vi.stubGlobal('fetch', vi.fn(async () => {
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
      return new Response('', { status: 503 })
    }))
    const roster = await getRoster(120)
    expect(roster.members.filter((m) => m.serving)).toHaveLength(430)
    expect(fetch).toHaveBeenCalledTimes(20)
    expect(peak).toBeLessThanOrEqual(5)
  })

  it('leaves the district unknown when Congress.gov does not answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })))
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED })
    const roster = await getRoster(119)
    expect(roster.byId.get('G000607')).toMatchObject({ serving: true, district: null })
  })

  it('caches a good load and does not cache a failed one', async () => {
    db.responses.politicians = { data: null, error: { message: 'down' } }
    await expect(getRoster(119)).rejects.toThrow(/politicians: down/)
    seedRosterTables(db, { politicians: POLITICIANS, terms: TERMS, seated: SEATED })
    const first = await getRoster(119)
    const calls = db.calls.length
    expect(await getRoster(119)).toBe(first)
    expect(db.calls.length).toBe(calls)
  })
})

// The rows as etl/memberTerms.ts keeps them: checked dates (shared/memberService.js).
describe('getRoster: the dates say who left, the roll calls check the rest', () => {
  const day = (iso) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) })
  const row = (id, congress, chamber, state, district, term_start, term_end = null) => ({ bioguide_id: id, congress, chamber, state, district, party: 'R', term_start, term_end, source: 'congress_gov+congress_legislators' })
  const old = (id, chamber, state, district, end) => row(id, 119, chamber, state, district, '2025-01-03', end)
  const person = (id, name, chamber, state) => ({ id, name, chamber, state, district: null, party: 'Republican' })
  const PEOPLE = [
    person('G000359', 'Lindsey Graham', 'senate', 'SC'),   // left in July
    person('H001104', 'Jon Husted', 'senate', 'OH'),       // left on December 15
    person('B000944', 'Sherrod Brown', 'senate', 'OH'),    // sworn in that day
    person('M001242', 'Bernie Moreno', 'senate', 'OH'),    // four more years
    person('J000299', 'Mike Johnson', 'house', 'LA'),
    person('T000468', 'Dina Titus', 'house', 'NV'),
    person('N000147', 'Eleanor Norton', 'house', 'DC'),
  ]
  const DATES = [
    old('G000359', 'senate', 'SC', null, '2026-07-11'),
    old('H001104', 'senate', 'OH', null, '2026-12-15'),
    row('B000944', 119, 'senate', 'OH', null, '2026-12-15'),
    old('M001242', 'senate', 'OH', null),
    old('J000299', 'house', 'LA', '4'),
    old('T000468', 'house', 'NV', '1'),
    old('N000147', 'house', 'DC', '0'),
  ]
  // `calls`: who is listed, by the start of the roll call id.
  function seed({ rows = DATES, calls, voted_at = '2026-12-12' }) {
    db.responses.politicians = { data: PEOPLE }
    db.responses.member_congress_terms = ({ ops }) => ({ data: rows.filter((r) => r.congress === ops.find(([op]) => op === 'eq')[2]) })
    db.responses.roll_calls = ({ ops }) => {
      const base = ops.find(([op]) => op === 'like')[2].slice(0, -1)
      return { data: calls[base] ? [{ id: `${base}2-9`, voted_at }] : [] }
    }
    db.responses.votes = ({ ops }) => {
      const call = ops.find(([op, column]) => op === 'eq' && column === 'roll_call_id')?.[2]
      return { data: call ? calls[call.slice(0, -3)].map((id) => ({ politician_id: id })) : [] }
    }
  }
  const DECEMBER = { 'senate-119-': ['H001104', 'M001242', ...filler('S', 96)], 'house-119-': ['T000468', ...filler('H', 428)] }
  const serving = async () => {
    const roster = await getRoster()
    return [roster, Object.fromEntries(PEOPLE.map((p) => [p.name.split(' ').at(-1), roster.byId.get(p.id).serving]))]
  }
  const currentMember = (value) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ member: value == null ? {} : { currentMember: value } }))))

  beforeEach(() => { db.reset(); _resetRosterCache(); vi.stubEnv('CONGRESS_API_KEY', 'test-key'); currentMember(null) })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers() })

  it('believes the dates over an older roll call, and does not ask about anybody they settle', async () => {
    day('2026-12-25T15:00:00Z')
    currentMember(true)
    seed({ calls: DECEMBER })
    const [roster, who] = await serving()
    // Husted is on the roll call of December 12 and Brown is not.
    expect(who).toEqual({ Graham: false, Husted: false, Brown: true, Moreno: true, Johnson: true, Titus: true, Norton: true })
    expect(roster).toMatchObject({ congress: 119, voteCongress: 119, awaiting: null })
    expect(fetch.mock.calls.map(([url]) => /member\/(\w+)/.exec(url)[1])).toEqual(['J000299'])
  })

  it.each([[true, true], [false, false], [null, true]])('asks Congress.gov (%s) about a member who should be on the newest roll call and is not', async (answer, expected) => {
    day('2026-12-25T15:00:00Z')
    currentMember(answer)
    seed({ calls: DECEMBER })
    expect((await serving())[1].Johnson).toBe(expected)
  })

  it('finds somebody who is back on the newest roll call before the list has them, in the chamber that voted', async () => {
    day('2026-12-25T15:00:00Z')
    const rows = [...DATES.filter((r) => r.bioguide_id !== 'J000299'), { ...row('J000299', 118, 'senate', 'LA', null, '2023-01-03', '2025-01-03') }]
    seed({ rows, calls: { ...DECEMBER, 'house-119-': ['J000299', ...DECEMBER['house-119-']] } })
    const [roster, who] = await serving()
    expect(who.Johnson).toBe(true)
    expect(roster.byId.get('J000299').chamber).toBe('house')
  })

  // Matt Gaetz was elected to the 119th and never sat in it. Congress.gov has a row for him.
  it('does not take a row nobody checked for a seat, once the others are checked', async () => {
    day('2026-12-25T15:00:00Z')
    const unchecked = { ...old('T000468', 'house', 'NV', '1'), source: 'congress_gov' }
    // No complete roll call of the House: only the rows can say.
    const calls = { 'senate-119-': DECEMBER['senate-119-'] }
    seed({ rows: DATES.map((r) => (r.bioguide_id === 'T000468' ? unchecked : r)), calls })
    expect((await serving())[1]).toMatchObject({ Titus: false, Johnson: true })
    // Before anybody's dates were checked the rows are all there is.
    _resetRosterCache()
    seed({ rows: DATES.map((r) => ({ ...r, source: 'congress_gov' })), calls })
    expect((await serving())[1]).toMatchObject({ Titus: true, Johnson: true })
  })

  it('at noon on January 3 says nobody serves and nobody left, except who had left before', async () => {
    day('2027-01-03T17:00:00Z')
    seed({ calls: DECEMBER })
    const [roster, who] = await serving()
    expect(who).toEqual({ Graham: false, Husted: false, Brown: null, Moreno: null, Johnson: null, Titus: null, Norton: null })
    expect(roster).toMatchObject({ congress: 119, voteCongress: 119, awaiting: 120 })
    expect(roster.byId.get('T000468').district).toBe('1')
    expect(fetch).not.toHaveBeenCalled()
    // A list by state shows them, a former senator only on request.
    expect(searchRoster(roster, { state: 'OH' }).map((r) => r.member.name)).toEqual(['Bernie Moreno', 'Sherrod Brown'])
  })

  it('an hour later knows the senators whose terms go on, and nobody else yet', async () => {
    day('2027-01-03T18:00:00Z')
    const rows = [...DATES.map((r) => (r.bioguide_id === 'M001242' ? { ...r, term_end: '2027-01-03' } : r)), row('M001242', 120, 'senate', 'OH', null, '2027-01-03')]
    seed({ rows, calls: DECEMBER })
    const [roster, who] = await serving()
    expect(who).toEqual({ Graham: false, Husted: false, Brown: null, Moreno: true, Johnson: null, Titus: null, Norton: null })
    // Votes are still the last Congress's.
    expect(roster).toMatchObject({ congress: 120, voteCongress: 119, awaiting: 120 })
  })

  it('takes the first roll call of the new House as its membership, and carries no senator over', async () => {
    day('2027-01-03T22:00:00Z')
    seed({ calls: { ...DECEMBER, 'house-120-': ['T000468', ...filler('H', 428)] }, voted_at: '2027-01-03' })
    const [roster, who] = await serving()
    expect(who).toEqual({ Graham: false, Husted: false, Brown: null, Moreno: null, Johnson: false, Titus: true, Norton: null })
    expect(roster).toMatchObject({ congress: 120, voteCongress: 120, awaiting: 120, houseCongress: 120 })
    // The old number can be another place on the new map.
    expect(roster.byId.get('T000468').district).toBeNull()
  })

  it('once the list has the new terms, knows who left with the old Congress', async () => {
    day('2027-01-04T15:00:00Z')
    const closed = DATES.map((r) => ({ ...r, term_end: r.term_end ?? '2027-01-03' }))
    const rows = [...closed, ...['M001242', 'J000299', 'T000468', 'B000944'].map((id) => { const r = DATES.find((x) => x.bioguide_id === id); return row(id, 120, r.chamber, r.state, r.district, '2027-01-03') })]
    seed({ rows, calls: DECEMBER })
    const [roster, who] = await serving()
    expect(who).toEqual({ Graham: false, Husted: false, Brown: true, Moreno: true, Johnson: true, Titus: true, Norton: false })
    expect(roster.awaiting).toBeNull()
  })
})

describe('member name search', () => {
  const roster = makeRoster([
    { id: 'S000148', name: 'Charles Schumer', chamber: 'senate', state: 'NY', party: 'Democrat' },
    { id: 'S000033', name: 'Bernie Sanders', chamber: 'senate', state: 'VT', party: 'Independent' },
    { id: 'O000172', name: 'Alexandria Ocasio-Cortez', chamber: 'house', state: 'NY', district: '14', party: 'Democrat' },
    { id: 'P000197', name: 'Nancy Pelosi', chamber: 'house', state: 'CA', district: '11', party: 'Democrat' },
    { id: 'M000087', name: 'Nancy Mace', chamber: 'house', state: 'SC', district: '1', party: 'Republican' },
    { id: 'J000299', name: 'Mike Johnson', chamber: 'house', state: 'LA', district: '4', party: 'Republican' },
    { id: 'J000301', name: 'Dusty Johnson', chamber: 'house', state: 'SD', district: '0', party: 'Republican' },
    { id: 'J000293', name: 'Ron Johnson', chamber: 'senate', state: 'WI', party: 'Republican' },
    { id: 'N000147', name: 'Eleanor Norton', chamber: 'house', state: 'DC', district: '0', party: 'Democrat' },
    { id: 'D000594', name: 'Monica De La Cruz', chamber: 'house', state: 'TX', district: '15', party: 'Republican' },
    { id: 'C001125', name: 'Troy Carter', chamber: 'house', state: 'LA', district: '2', party: 'Democrat' },
    { id: 'B001298', name: 'Don Bacon', chamber: 'house', state: 'NE', district: '2', party: 'Republican' },
    { id: 'C001103', name: 'Earl Carter', chamber: 'house', state: 'GA', district: '1', party: 'Republican' },
    { id: 'G000586', name: 'Jesús García', chamber: 'house', state: 'IL', district: '4', party: 'Democrat' },
    { id: 'C001098', name: 'Ted Cruz', chamber: 'senate', state: 'TX', party: 'Republican' },
    { id: 'M001242', name: 'Bernie Moreno', chamber: 'senate', state: 'OH', party: 'Republican' },
    { id: 'H001104', name: 'Jon Husted', chamber: 'senate', state: 'OH', party: 'Republican' },
    { id: 'V000137', name: 'J. Vance', chamber: 'senate', state: 'OH', party: 'Republican', serving: false },
  ])
  const find = (args) => searchRoster(roster, args).map((r) => r.member.id)

  it('accepts nicknames, titles, initials, middle names and close spellings', () => {
    expect(find({ query: 'Chuck Schumer' })).toEqual(['S000148'])
    expect(find({ query: 'Sen. Bernard Sanders' })).toEqual(['S000033'])
    expect(find({ query: 'AOC' })).toEqual(['O000172'])
    expect(find({ query: 'ocasio cortez' })).toEqual(['O000172'])
    expect(find({ query: 'Eleanor Holmes Norton' })).toEqual(['N000147'])
    expect(find({ query: 'pelosy' })).toEqual(['P000197'])
    expect(find({ query: 'Congresswoman Pelosi' })).toEqual(['P000197'])
    expect(find({ query: 'p000197' })).toEqual(['P000197'])
  })

  it('returns only the best tier, so a full name does not drag in everyone sharing a family name', () => {
    expect(find({ query: 'Mike Johnson' })).toEqual(['J000299'])
    expect(find({ query: 'Johnson' }).sort()).toEqual(['J000293', 'J000299', 'J000301'])
    // A given name alone lists everyone with it; a wrong family name matches nobody.
    expect(find({ query: 'Nancy' }).sort()).toEqual(['M000087', 'P000197'])
    expect(find({ query: 'Nancy Smith' })).toEqual([])
    // "Cruz" is the whole family name of one member and part of another's.
    expect(find({ query: 'Ted Cruz' })).toEqual(['C001098'])
    expect(find({ query: 'zzzz' })).toEqual([])
  })

  it('reads a seat hint and applies filters', () => {
    expect(parseMemberQuery('Sen. Ted Cruz (R-TX)')).toEqual({ tokens: ['ted', 'cruz'], party: 'Republican', state: 'TX', district: null, chamber: 'senate' })
    expect(find({ query: 'Johnson (R-WI)' })).toEqual(['J000293'])
    expect(find({ query: 'Johnson', chamber: 'house', state: 'South Dakota' })).toEqual(['J000301'])
    expect(find({ query: 'Cruz', party: 'D' })).toEqual([])
  })

  it('parses lowercase seat hints, numbered districts, at-large seats and dotted initials', () => {
    expect(parseMemberQuery('Troy Carter (d-la)')).toEqual({ tokens: ['troy', 'carter'], party: 'Democrat', state: 'LA', district: null, chamber: null })
    expect(parseMemberQuery('Don Bacon R-NE-2')).toEqual({ tokens: ['don', 'bacon'], party: 'Republican', state: 'NE', district: '2', chamber: null })
    expect(parseMemberQuery('(D-AK-AL)')).toEqual({ tokens: [], party: 'Democrat', state: 'AK', district: '0', chamber: null })
    expect(parseMemberQuery('A. O. C.')).toEqual({ tokens: ['aoc'], party: null, state: null, district: null, chamber: null })
    expect(find({ query: 'Troy Carter (d-la)' })).toEqual(['C001125'])
    expect(find({ query: 'Don Bacon R-NE-2' })).toEqual(['B001298'])
    expect(find({ query: 'Don Bacon R-NE-1' })).toEqual([])
    expect(find({ query: 'A. O. C.' })).toEqual(['O000172'])
  })

  it('uses titles for chamber selection, with an explicit override', () => {
    for (const title of ['Rep.', 'Representative', 'Congressman', 'Congresswoman', 'Delegate', 'Speaker']) {
      expect(parseMemberQuery(`${title} Johnson`).chamber).toBe('house')
    }
    for (const title of ['Sen.', 'Senator']) expect(parseMemberQuery(`${title} Johnson`).chamber).toBe('senate')
    expect(find({ query: 'Rep. Johnson' })).toEqual(['J000301', 'J000299'])
    expect(find({ query: 'Rep. Ron Johnson' })).toEqual(['J000301', 'J000299'])
    expect(find({ query: 'Rep. Ron Johnson', ignoreTitle: true })).toEqual(['J000293'])
    expect(find({ query: 'Rep. Ron Johnson', chamber: 'senate' })).toEqual(['J000293'])
    expect(find({ query: 'Sen. Mike Johnson R-LA-4' })).toEqual(['J000299'])
  })

  it('applies state, chamber and party filters to Bioguide searches and resolves additional nicknames', () => {
    expect(find({ query: 'p000197', state: 'CA', chamber: 'house', party: 'D' })).toEqual(['P000197'])
    expect(find({ query: 'P000197', state: 'NY' })).toEqual([])
    expect(find({ query: 'P000197', chamber: 'senate' })).toEqual([])
    expect(find({ query: 'P000197', party: 'R' })).toEqual([])
    expect(find({ query: 'Buddy Carter' })).toEqual(['C001103'])
    expect(find({ query: 'Chuy Garcia' })).toEqual(['G000586'])
  })

  it('lists sitting members in seat order without a name, and former ones only on request', () => {
    expect(find({ state: 'OH', chamber: 'senate' })).toEqual(['M001242', 'H001104'])
    expect(find({ state: 'Ohio', chamber: 'senate', includeFormer: true })).toEqual(['M001242', 'V000137', 'H001104'])
    // A name search still finds a member who left, marked as not serving.
    const vance = searchRoster(roster, { query: 'Vance' })
    expect(vance).toHaveLength(1)
    expect(vance[0].member.serving).toBe(false)
  })

  it('normalizes names, states and parties', () => {
    expect(nameTokens('André O’Rourke-Smith Jr.')).toEqual(['andre', 'orourke', 'smith', 'jr'])
    expect(scoreName(['chuck', 'schumer'], 'Charles Schumer')).toBe(100)
    expect(scoreName(['schumer'], 'Charles Schumer')).toBe(100)
    expect(scoreName(['shumer'], 'Charles Schumer')).toBeLessThan(40)
    expect(scoreName(['shumer'], 'Charles Schumer')).toBeGreaterThan(0)
    expect(scoreName(['smith'], 'Charles Schumer')).toBe(0)
    expect(stateCode('california')).toBe('CA')
    expect(stateCode('dc')).toBe('DC')
    expect(stateCode('Atlantis')).toBeNull()
    expect(partyName('D')).toBe('Democrat')
    expect(partyName('Republican')).toBe('Republican')
    expect(partyName('I')).toBe('Independent')
    expect(currentCongress(new Date('2026-11-25T00:00:00Z'))).toBe(119)
    expect(currentCongress(new Date('2027-01-03T16:59:59Z'))).toBe(119)
    expect(currentCongress(new Date('2027-01-03T17:00:00Z'))).toBe(120)
  })
})
