import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { districtFromGeographies, geocodeAddress, geocodeZip } from '../../api/_lib/geocode.js'
import { censusVintage, listedCongress, seatedCongress } from '../../shared/censusVintage.js'

// Server-side geocoder behind the MCP find_representatives tool. Montana has
// two districts; Wyoming is at-large (shared/atLargeStates.js).

const geos = (cd) => ({ '120th Congressional Districts': [cd] })
const MT2 = { CD120: '02', GEOID: '3002', STATE: '30', BASENAME: '2' }
const WY = { CD120: '00', GEOID: '5600', STATE: '56', BASENAME: 'Congressional District (at Large)' }

function mockFetch(routes) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    const hit = routes.find(([re]) => re.test(String(url)))
    if (!hit) throw new Error(`unexpected fetch ${url}`)
    return { ok: true, status: 200, json: async () => hit[1] }
  })
}

afterEach(() => vi.restoreAllMocks())

describe('districtFromGeographies', () => {
  it('reads MT-02 and WY at-large from live-shaped Census rows', () => {
    expect(districtFromGeographies(geos(MT2))).toMatchObject({ state: 'MT', district: '2' })
    expect(districtFromGeographies(geos(WY))).toMatchObject({ state: 'WY', district: '0' })
  })

  // ACS2025_Current rows carry the 119th districts but no CD119 field.
  it('falls back to GEOID when the row has no CDnnn field', () => {
    const tx = { '119th Congressional Districts': [{ GEOID: '4837', CDSESSN: '119' }] }
    const de = { '119th Congressional Districts': [{ GEOID: '1000', BASENAME: 'Congressional District (at Large)' }] }
    expect(districtFromGeographies(tx)).toMatchObject({ state: 'TX', district: '37' })
    expect(districtFromGeographies(de)).toMatchObject({ state: 'DE', district: '0' })
  })
})

describe('the lines of a Congress', () => {
  // Census "Current" moved to the 120th Congress's maps before those members
  // are seated; mid-decade redraws (Texas) would name the wrong member.
  it('come from the vintage that carries them, and Missouri kept its own', () => {
    expect(censusVintage(119)).toBe('ACS2025_Current')
    expect(censusVintage(120)).toBe('Current_Current')
    expect(censusVintage(120, 'TX')).toBe('Current_Current')
    expect(censusVintage(120, 'MO')).toBe('ACS2025_Current')
  })

  it('change at noon in Washington on January 3, 2027', () => {
    expect(seatedCongress(new Date('2027-01-03T16:59:59.999Z'))).toBe(119)
    expect(seatedCongress(new Date('2027-01-03T17:00:00.000Z'))).toBe(120)
  })

  it('follow the member list, whatever the time', () => {
    const noon = new Date('2027-01-03T17:00:00Z')
    expect(listedCongress([2019, 2026, 2025], noon)).toBe(119)
    expect(listedCongress([2019, 2027, undefined], noon)).toBe(120)
    expect(listedCongress([], noon)).toBe(120)
  })
})

// Shapes copied from live Census Geocoder responses for Kansas City (2026-12-24). Missouri kept its lines.
describe('Missouri after January 3, 2027', () => {
  const kansasCity = async (url) => ({
    ok: true, status: 200,
    json: async () => {
      if (/zippopotam/.test(url)) return { places: [{ 'state abbreviation': 'MO', 'place name': 'Kansas City', latitude: '39.09', longitude: '-94.58' }] }
      const geographies = /vintage=ACS2025_Current/.test(url)
        ? { '119th Congressional Districts': [{ GEOID: '2905', STATE: '29' }] }
        : { '120th Congressional Districts': [{ CD120: '04', GEOID: '2904', STATE: '29' }] }
      return { result: /onelineaddress/.test(url) ? { addressMatches: [{ matchedAddress: '414 E 12TH ST, KANSAS CITY, MO, 64106', geographies }] } : { geographies } }
    },
  })
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T12:00:00Z') }) })
  afterEach(() => vi.useRealTimers())

  it('finds the seat an address votes for, not the one on the rejected map', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(kansasCity)
    expect(await geocodeAddress('414 E 12th St, Kansas City, MO 64106')).toMatchObject({ state: 'MO', district: '5', precision: 'address' })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('does the same for a ZIP, and asks Census once because the ZIP names the state', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(kansasCity)
    expect(await geocodeZip('64106')).toMatchObject({ state: 'MO', district: '5' })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('names no district when Census puts the address in another state each time', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const GEOID = /vintage=ACS2025_Current/.test(url) ? '2003' : '2905'
      return { ok: true, status: 200, json: async () => ({ result: { addressMatches: [{ matchedAddress: 'STATE LINE RD', geographies: { 'Congressional Districts': [{ GEOID, STATE: GEOID.slice(0, 2) }] } }] } }) }
    })
    expect(await geocodeAddress('1 State Line Rd, Kansas City')).toBeNull()
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('uses the old lines for members of the old Congress', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(kansasCity)
    expect(await geocodeAddress('414 E 12th St, Kansas City, MO 64106', 119)).toMatchObject({ state: 'MO', district: '5' })
    expect(f).toHaveBeenCalledTimes(1)
  })
})

describe('geocodeAddress', () => {
  it('resolves a Billings, MT street address to district 2', async () => {
    mockFetch([[/onelineaddress/, { result: { addressMatches: [{ matchedAddress: '315 N 24TH ST, BILLINGS, MT, 59101', geographies: geos(MT2) }] } }]])
    const r = await geocodeAddress('315 N 24th St, Billings, MT 59101')
    expect(r).toMatchObject({ state: 'MT', district: '2', precision: 'address' })
  })
})

describe('geocodeZip', () => {
  it('flags a Montana ZIP as a centroid guess, never as the at-large seat', async () => {
    mockFetch([
      [/zippopotam/, { places: [{ 'state abbreviation': 'MT', 'place name': 'Billings', latitude: '45.78', longitude: '-108.5' }] }],
      [/coordinates/, { result: { geographies: geos(MT2) } }],
    ])
    const r = await geocodeZip('59101')
    expect(r.state).toBe('MT')
    expect(r.district).toBe('2')
    expect(r.note).toMatch(/ZIP centroid/)
  })

  it('resolves a Wyoming ZIP to the at-large seat exactly, without a centroid lookup', async () => {
    const f = mockFetch([[/zippopotam/, { places: [{ 'state abbreviation': 'WY', 'place name': 'Cheyenne', latitude: '41.1', longitude: '-104.8' }] }]])
    const r = await geocodeZip('82001')
    expect(r).toEqual({ state: 'WY', district: '0', precision: 'zip', city: 'Cheyenne', note: null })
    expect(f).toHaveBeenCalledTimes(1)
  })
})
