import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('axios', () => ({ default: { create: () => ({ get, interceptors: { request: { use: vi.fn() } } }) } }))

// The site matches an address with a member list from Congress.gov, so the
// district has to be on the lines those members were elected on. Congress.gov
// can list the new members later than noon on January 3, 2027.

const list = (startYear) => ({ data: { members: [
  { bioguideId: 'S000001', state: 'Texas', terms: { item: [{ chamber: 'Senate', startYear: 2021 }] } },
  { bioguideId: 'H000001', state: 'Texas', district: 10, terms: { item: [{ chamber: 'House of Representatives', startYear }] } },
] } })

// Shapes copied from live Census Geocoder answers (2026-12-24).
const LINES = {
  Austin: { ACS2025_Current: { GEOID: '4837', STATE: '48' }, Current_Current: { CD120: '10', GEOID: '4810', STATE: '48' } },
  'Kansas City': { ACS2025_Current: { GEOID: '2905', STATE: '29' }, Current_Current: { CD120: '04', GEOID: '2904', STATE: '29' } },
  // Made up: another state each time.
  Nowhere: { ACS2025_Current: { GEOID: '2003', STATE: '20' }, Current_Current: { GEOID: '2904', STATE: '29' } },
}

describe('the lines an address is looked up on', () => {
  let asked
  beforeEach(() => {
    asked = []
    vi.resetModules()
    get.mockReset()
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T12:00:00Z') })
    vi.spyOn(document.head, 'appendChild').mockImplementation((script) => {
      const query = new URL(script.src).searchParams
      asked.push(query.get('vintage'))
      const row = LINES[query.get('city')][query.get('vintage')]
      queueMicrotask(() => window[query.get('callback')]({ result: { addressMatches: [{ geographies: { 'Congressional Districts': [row] } }] } }))
      return script
    })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
  const lookUp = async (city, state) => (await import('../../src/services/district')).getCongressionalDistrict('1 Main St', city, state, '')

  it('are the old ones while Congress.gov still lists the old members', async () => {
    get.mockResolvedValue(list(2025))
    expect(await lookUp('Austin', 'TX')).toEqual({ state: 'TX', district: '37' })
    expect(asked).toEqual(['ACS2025_Current'])
  })

  it('are the new ones once the new members are listed', async () => {
    get.mockResolvedValue(list(2027))
    expect(await lookUp('Austin', 'TX')).toEqual({ state: 'TX', district: '10' })
  })

  it('are the ones Missouri kept, also with the new members', async () => {
    get.mockResolvedValue(list(2027))
    expect(await lookUp('Kansas City', 'MO')).toEqual({ state: 'MO', district: '5' })
    expect(asked).toEqual(['Current_Current', 'ACS2025_Current'])
  })

  it('follow the calendar when the member list cannot be read', async () => {
    get.mockRejectedValue(new Error('down'))
    expect(await lookUp('Austin', 'TX')).toEqual({ state: 'TX', district: '10' })
  })

  it('give no district when the two answers name different states', async () => {
    get.mockResolvedValue(list(2027))
    expect(await lookUp('Nowhere', 'MO')).toBeNull()
    expect(asked).toHaveLength(2)
  })
})
