import { createClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// "Find my reps", the letter tool, the members list and the map all start from
// Congress.gov's list. It can be days late, so member_congress_terms has the
// last word on who left. Everything between the two is real here; only the two
// servers are not.

const mocks = vi.hoisted(() => ({ db: null, get: vi.fn() }))
vi.mock('../../src/lib/supabase', () => ({ get supabase() { return mocks.db } }))
vi.mock('axios', () => ({ default: { create: () => ({ get: mocks.get, interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) } }))

const CHECKED = 'congress_gov+congress_legislators'
const row = (bioguide_id, congress, chamber, state, district, term_start, term_end = null, source = CHECKED) =>
  ({ bioguide_id, congress, chamber, state, district, party: 'R', term_start, term_end, source })

// Real members and real dates (December 25, 2026).
const boebert = (end) => row('B000825', 119, 'house', 'CO', '4', '2025-01-03', end)
const LEFT_CO4 = boebert('2026-12-21')
const washington = (congress, start) => ['C000127', 'M001111'].map((id) => row(id, congress, 'senate', 'WA', null, start))
const smith = (congress, start) => row('S000510', congress, 'house', 'WA', '9', start)
const PROFILES = [
  { id: 'C000127', name: 'Maria Cantwell', party: 'Democrat', photo_url: 'https://example.org/c.jpg' },
  { id: 'M001111', name: 'Patty Murray', party: 'Democrat', photo_url: 'https://example.org/m.jpg' },
  { id: 'S000510', name: 'Adam Smith', party: 'Democrat', photo_url: 'https://example.org/s.jpg' },
]

const listed = (bioguideId, name, state, district = null) => ({
  bioguideId, name, state, district, partyName: 'Republican',
  terms: { item: [{ chamber: district == null ? 'Senate' : 'House of Representatives', startYear: 2025 }] },
})
const others = (count) => Array.from({ length: count }, (_, i) => listed(`X${String(i).padStart(6, '0')}`, `Other, ${i}`, 'Ohio', 99))
const NOW_LISTED = [
  listed('B000825', 'Boebert, Lauren', 'Colorado', 4),
  listed('C000127', 'Cantwell, Maria', 'Washington'),
  listed('M001111', 'Murray, Patty', 'Washington'),
  listed('S000510', 'Smith, Adam', 'Washington', 9),
]

let terms
let lists
let down // true, or how many reads of our own tables still fail
let noVotes // whether later votes of those who left cannot be read
beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T15:00:00Z') })
  for (const kind of ['log', 'warn', 'error']) vi.spyOn(console, kind).mockImplementation(() => {})
  down = false
  noVotes = false
  terms = [LEFT_CO4, ...washington(119, '2025-01-03'), smith(119, '2025-01-03')]
  lists = { 119: [...others(520), ...NOW_LISTED], 120: [] }
  mocks.get.mockReset().mockImplementation(async (path, { params }) => {
    const members = lists[path.match(/^\/member\/congress\/(\d+)$/)[1]]
    return { data: { members: members.slice(params.offset, params.offset + params.limit), pagination: { count: members.length } } }
  })
  mocks.db = createClient('https://example.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: {
      fetch: async (input) => {
        if (down && (down === true || down-- > 0)) return Response.json({ message: 'down' }, { status: 500 })
        const url = new URL(input)
        const table = url.pathname.split('/').at(-1)
        const only = (column) => url.searchParams.get(column)?.replace(/^(eq|in)\.\(?|\)$/g, '').split(',')
        if (table === 'votes' && noVotes) return Response.json({ message: 'timeout' }, { status: 500 })
        const rows = { member_congress_terms: terms, politicians: PROFILES, votes: [] }[table]
        return Response.json(rows.filter((r) => ['congress', 'id'].every((c) => !only(c) || only(c).includes(String(r[c])))))
      },
    },
  })
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const at = (iso) => vi.setSystemTime(new Date(iso))
const lookUp = async (state, district) => {
  const { getHouseRepForDistrict, getSenatorsForState, memberListNote } = await import('../../src/services/district')
  const [house, senators] = await Promise.all([getHouseRepForDistrict(state, district), getSenatorsForState(state)])
  return { house: house?.name ?? null, senators: senators.map((m) => m.name), note: memberListNote() }
}
const everybody = async () => {
  const batches = []
  const { getAllCurrentMembers } = await import('../../src/services/congress')
  await getAllCurrentMembers((members, done) => batches.push({ members, done }))
  expect(batches.at(-1).done).toBe(true)
  expect(batches.slice(0, -1).some((b) => b.done)).toBe(false)
  return batches.at(-1).members.filter((m) => !m.bioguideId.startsWith('X'))
}
const NOTE = 'The 120th Congress began January 3, 2027. We are still updating who serves in it.'
const UNREAD = 'We could not check just now whether anybody here has left office in the last few days.'

describe('who a lookup offers', () => {
  it('is nobody who left, though Congress.gov still lists them', async () => {
    expect(await lookUp('CO', '4')).toEqual({ house: null, senators: [], note: '' })
    expect((await everybody()).map((m) => m.bioguideId)).toEqual(['C000127', 'M001111', 'S000510'])
  })

  it('is also who left while nobody can say whether they are back, and says so', async () => {
    noVotes = true
    expect(await lookUp('CO', '4')).toEqual({ house: 'Boebert, Lauren', senators: [], note: UNREAD })
  })

  it('is everybody else on the list', async () => {
    expect(await lookUp('WA', '9')).toEqual({ house: 'Smith, Adam', senators: ['Cantwell, Maria', 'Murray, Patty'], note: '' })
  })

  it('is Congress.gov’s list as it stands while our own dates cannot be read, or nobody checked them', async () => {
    down = true
    expect(await lookUp('CO', '4')).toEqual({ house: 'Boebert, Lauren', senators: [], note: UNREAD })
    vi.resetModules()
    down = false
    terms = [{ ...boebert(null), source: 'congress_gov' }]
    expect((await lookUp('CO', '4')).house).toBe('Boebert, Lauren')
  })

  it('asks for our own dates twice before it goes on without them', async () => {
    down = 1
    expect(await lookUp('CO', '4')).toEqual({ house: null, senators: [], note: '' })
  })

  // Kevin Hern moved from the House to the Senate; Congress.gov can have him in his old seat for days.
  it('stands with the seat they hold now, not the one Congress.gov still has', async () => {
    lists[119].push(listed('H001082', 'Hern, Kevin', 'Oklahoma', 1), listed('N000001', 'New, Member', 'Oklahoma', 1))
    terms.push(row('H001082', 119, 'house', 'OK', '1', '2025-01-03', '2026-12-15'), row('H001082', 119, 'senate', 'OK', null, '2026-12-15'))
    terms.push({ ...smith(119, '2025-01-03'), district: '10' })
    terms = terms.filter((t) => !(t.bioguide_id === 'S000510' && t.district === '9'))
    expect(await lookUp('OK', '1')).toEqual({ house: 'New, Member', senators: ['Hern, Kevin'], note: '' })
    expect((await everybody()).filter((m) => m.bioguideId === 'H001082').map((m) => [m.chamber, m.state, m.district ?? null])).toEqual([['senate', 'OK', null]])
    expect([(await lookUp('WA', '9')).house, (await lookUp('WA', '10')).house]).toEqual([null, 'Smith, Adam'])
  })

  it('does not bring back somebody Congress.gov has dropped before our dates say so', async () => {
    terms = [boebert(null)]
    lists[119] = lists[119].filter((m) => m.bioguideId !== 'B000825')
    expect((await lookUp('CO', '4')).house).toBeNull()
  })
})

describe('the first days of the 120th Congress', () => {
  it('changes at noon Eastern, also for a list read a minute earlier', async () => {
    at('2027-01-03T16:59:00Z')
    expect((await lookUp('WA', '9')).house).toBe('Smith, Adam')
    at('2027-01-03T17:00:00Z')
    expect(await lookUp('WA', '9')).toEqual({ house: null, senators: [], note: NOTE })
  })

  // The list is read page by page, and noon can pass between two of them.
  it('starts again when noon passes while the list is being read', async () => {
    terms.push(...washington(120, '2027-01-03'))
    const answer = mocks.get.getMockImplementation()
    mocks.get.mockImplementation((path, options) => { if (options.params.offset) at('2027-01-03T17:00:00Z'); return answer(path, options) })
    at('2027-01-03T16:59:59Z')
    expect((await everybody()).map((m) => [m.bioguideId, m.congress])).toEqual([['C000127', 120], ['M001111', 120]])
    vi.resetModules()
    at('2027-01-03T16:59:59Z')
    expect(await lookUp('WA', '9')).toEqual({ house: null, senators: ['Cantwell, Maria', 'Murray, Patty'], note: NOTE })
  })

  it('offers those our dates have in the new Congress while Congress.gov’s list is empty', async () => {
    at('2027-01-03T18:00:00Z')
    terms.push(...washington(120, '2027-01-03'))
    expect(await lookUp('WA', '9')).toEqual({ house: null, senators: ['Cantwell, Maria', 'Murray, Patty'], note: NOTE })
    expect((await everybody()).map((m) => [m.name, m.state, m.chamber, m.party, m.congress])).toEqual([
      ['Cantwell, Maria', 'WA', 'senate', 'D', 120],
      ['Murray, Patty', 'WA', 'senate', 'D', 120],
    ])
  })

  it('finds a House member in the district of the new term, not the old one', async () => {
    at('2027-01-04T15:00:00Z')
    terms.push({ ...smith(120, '2027-01-03'), district: '10' })
    expect((await lookUp('WA', '9')).house).toBeNull()
    expect((await lookUp('WA', '10')).house).toBe('Smith, Adam')
  })

  it('joins what Congress.gov has so far with what we have', async () => {
    at('2027-01-04T15:00:00Z')
    terms.push(washington(120, '2027-01-03')[0])
    lists[120] = [listed('N000001', 'New, Member', 'Washington', 9), listed('C000127', 'Cantwell, Maria', 'Washington')]
    expect(await lookUp('WA', '9')).toEqual({ house: 'New, Member', senators: ['Cantwell, Maria'], note: NOTE })
  })

  it('takes the new list once it is whole, before our own dates are in', async () => {
    at('2027-01-04T15:00:00Z')
    // Somebody who left the old Congress early and is back in the new one.
    lists[120] = [...others(530), listed('B000825', 'Boebert, Lauren', 'Colorado', 4), listed('C000127', 'Cantwell, Maria', 'Washington')]
    expect(await lookUp('CO', '4')).toEqual({ house: 'Boebert, Lauren', senators: [], note: '' })
    expect((await lookUp('WA', '9')).senators).toEqual(['Cantwell, Maria'])
  })

  // On December 25, 2026 Congress.gov took 5 to 15 seconds to say that the
  // 120th Congress has no members yet, or gave no answer at all.
  it('goes on with our own dates when Congress.gov does not answer, and does not wait long for it', async () => {
    at('2027-01-03T18:00:00Z')
    terms.push(...washington(120, '2027-01-03'))
    mocks.get.mockRejectedValue(new Error('timeout of 8000ms exceeded'))
    expect(await lookUp('WA', '9')).toEqual({ house: null, senators: ['Cantwell, Maria', 'Murray, Patty'], note: NOTE })
    expect((await everybody()).map((m) => m.bioguideId)).toEqual(['C000127', 'M001111'])
    expect(mocks.get.mock.calls.every(([, { timeout }]) => timeout > 0 && timeout <= 10_000)).toBe(true)
  })

  it('goes on with what it has when a later page gets no answer', async () => {
    at('2027-01-04T15:00:00Z')
    terms.push(...washington(120, '2027-01-03'))
    lists[120] = [listed('N000001', 'New, Member', 'Washington', 9), ...others(400)]
    const answer = mocks.get.getMockImplementation()
    mocks.get.mockImplementation((path, options) => (options.params.offset ? Promise.reject(new Error('504')) : answer(path, options)))
    expect(await lookUp('WA', '9')).toEqual({ house: 'New, Member', senators: ['Cantwell, Maria', 'Murray, Patty'], note: NOTE })
  })

  it.each(['2026-12-25T15:00:00Z', '2027-06-01T15:00:00Z'])('fails without Congress.gov at any other time (%s)', async (day) => {
    at(day)
    mocks.get.mockRejectedValue(new Error('Request failed with status code 504'))
    await expect(lookUp('WA', '9')).rejects.toThrow('504')
    expect(mocks.get.mock.calls[0][1].timeout).toBeUndefined()
  })

  it('offers nobody from the old Congress when our dates cannot be read', async () => {
    at('2027-01-03T18:00:00Z')
    down = true
    expect(await lookUp('WA', '9')).toEqual({ house: null, senators: [], note: NOTE })
  })
})
