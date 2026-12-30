import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('axios', () => ({ default: { create: () => ({ get, interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) } }))
vi.mock('../../src/services/memberTerms', () => ({ getServices: async () => new Map() }))

// The site matches an address with a list of members, so the district has to be
// on the lines those members were elected on. The list changes at noon on
// January 3, 2027: from then on nobody of the old Congress is offered
// (memberList.test.js), even if Congress.gov lists the new members later.

const member = (bioguideId, district) => ({ bioguideId, name: bioguideId, state: 'Texas', district, terms: { item: [{ chamber: 'House of Representatives', startYear: 2025 }] } })
const LISTS = {
  119: [member('OLD10', 10), member('OLD37', 37)],
  120: [member('NEW10', 10), member('NEW37', 37)],
}
/** `count` is how many members the new Congress's list has so far. */
const congressGov = (count) => async (path) => {
  const congress = Number(path.match(/^\/member\/congress\/(\d+)$/)[1])
  return { data: { members: congress === 119 || count ? LISTS[congress] : [], pagination: { count: congress === 119 ? 538 : count } } }
}

// Shapes copied from live Census Geocoder answers (2026-12-24).
const LINES = {
  Austin: { ACS2025_Current: { GEOID: '4837', STATE: '48' }, Current_Current: { CD120: '10', GEOID: '4810', STATE: '48' } },
  'Kansas City': { ACS2025_Current: { GEOID: '2905', STATE: '29' }, Current_Current: { CD120: '04', GEOID: '2904', STATE: '29' } },
  'San Juan': { Current_Current: { CD120: '98', GEOID: '7298', STATE: '72' } },
  // Made up: another state each time.
  Nowhere: { ACS2025_Current: { GEOID: '2003', STATE: '20' }, Current_Current: { GEOID: '2904', STATE: '29' } },
}

describe('the lines an address is looked up on', () => {
  let asked
  let meanwhile
  beforeEach(() => {
    asked = []
    meanwhile = () => {}
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.resetModules()
    get.mockReset()
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T12:00:00Z') })
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const query = new URL(script.src).searchParams
      asked.push(query.get('vintage'))
      meanwhile()
      const row = LINES[query.get('city')][query.get('vintage')]
      queueMicrotask(() => window[query.get('callback')]({ result: { addressMatches: [{ geographies: { 'Congressional Districts': [row] } }] } }))
      return script
    })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
  const lookUp = async (city, state) => (await import('../../src/services/district')).getCongressionalDistrict('1 Main St', city, state, '')
  const represents = async ({ state, district }) => (await (await import('../../src/services/district')).getHouseRepForDistrict(state, district))?.bioguideId

  it('are the old ones, with the old members, until noon on January 3', async () => {
    vi.setSystemTime(new Date('2027-01-03T16:59:59Z'))
    get.mockImplementation(congressGov(535))
    const found = await lookUp('Austin', 'TX')
    expect(found).toEqual({ state: 'TX', district: '37' })
    expect(asked).toEqual(['ACS2025_Current'])
    expect(await represents(found)).toBe('OLD37')
  })

  it.each([
    ['cannot be read', null, undefined],
    ['is empty', 0, undefined],
    ['is still being filled', 200, 'NEW10'],
    ['is whole', 535, 'NEW10'],
  ])('are the new ones from then on, while the new list %s', async (_, count, member) => {
    if (count === null) get.mockRejectedValue(new Error('down'))
    else get.mockImplementation(congressGov(count))
    const found = await lookUp('Austin', 'TX')
    expect(found).toEqual({ state: 'TX', district: '10' })
    expect(asked).toEqual(['Current_Current'])
    expect(await represents(found)).toBe(member)
  })

  it('go with their members when the new Congress begins during the lookup', async () => {
    vi.setSystemTime(new Date('2027-01-03T16:59:59Z'))
    get.mockImplementation(congressGov(535))
    meanwhile = () => vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
    const found = await lookUp('Austin', 'TX')
    expect(asked).toEqual(['ACS2025_Current', 'Current_Current'])
    expect(await represents(found)).toBe('NEW10')
  })

  it('are the ones Missouri kept, also with the new members', async () => {
    get.mockImplementation(congressGov(535))
    expect(await lookUp('Kansas City', 'MO')).toEqual({ state: 'MO', district: '5' })
    expect(asked).toEqual(['Current_Current', 'ACS2025_Current'])
  })

  it('name the place, whatever state was chosen for the address', async () => {
    get.mockImplementation(congressGov(535))
    expect(await lookUp('San Juan', 'MD')).toEqual({ state: 'PR', district: '0' })
  })

  it.each(['2026-12-25T15:00:00Z', '2027-06-01T15:00:00Z'])('are not guessed when the member list cannot be read (%s)', async (day) => {
    vi.setSystemTime(new Date(day))
    get.mockRejectedValue(new Error('down'))
    await expect(lookUp('Austin', 'TX')).rejects.toThrow('down')
    expect(asked).toEqual([])
  })

  it('give no district when the two answers name different states', async () => {
    get.mockImplementation(congressGov(535))
    expect(await lookUp('Nowhere', 'MO')).toBeNull()
    expect(asked).toHaveLength(2)
  })

  it('are named on every member for the map', async () => {
    const { getAllCurrentMembers } = await import('../../src/services/congress')
    get.mockImplementation(congressGov(535))
    vi.setSystemTime(new Date('2027-01-03T16:59:59Z'))
    expect((await getAllCurrentMembers()).map(m => [m.bioguideId, m.congress])).toEqual([['OLD10', 119], ['OLD37', 119]])
    vi.setSystemTime(new Date('2027-01-03T17:00:00Z'))
    expect((await getAllCurrentMembers()).map(m => [m.bioguideId, m.congress])).toEqual([['NEW10', 120], ['NEW37', 120]])
  })
})
