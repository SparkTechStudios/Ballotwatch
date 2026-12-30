import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { geoArea, geoContains } from 'd3-geo'
import { feature } from 'topojson-client'

// On January 3, 2027 the members change, and in nine states so do the lines.
// New members on old lines, or old members on new ones, name the wrong person.

const districts = (congress) => {
  const map = JSON.parse(readFileSync(`public/cd${congress}.json`, 'utf8'))
  return feature(map, Object.values(map.objects)[0]).features
}
const drawn = vi.hoisted(() => ({ from: '' }))
vi.mock('react-simple-maps', () => ({
  ComposableMap: ({ children }) => <svg>{children}</svg>,
  ZoomableGroup: ({ children }) => <g>{children}</g>,
  Geographies: ({ geography, children }) => {
    drawn.from = geography
    // Downtown Austin: TX-37 on the 2024 lines, TX-10 on the 2026 ones.
    const congress = geography.match(/\d+/)[0]
    const id = congress === '119' ? '37' : '10'
    return children({ geographies: [{ rsmKey: 'austin', properties: { STATEFP: '48', [`CD${congress}FP`]: id } }] })
  },
  Geography: ({ onClick }) => <path data-testid="austin" onClick={onClick} />,
}))
const getAllCurrentMembers = vi.hoisted(() => vi.fn())
vi.mock('../../src/services/congress', () => ({ getAllCurrentMembers }))
const listOf = (congress) => ['10', '37'].map((district) => ({ bioguideId: `X0000${district}`, name: `Member of ${district} in the ${congress}th`, chamber: 'house', state: 'TX', district, partyName: 'Independent', congress }))
const { default: DistrictMap } = await import('../../src/components/DistrictMap')
const { default: EachCongress } = await import('../../src/components/EachCongress')

describe('the district map', () => {
  afterEach(() => { cleanup(); vi.useRealTimers() })

  // Congress.gov can list the new members a day or more after noon on January 3.
  it.each([
    ['2027-01-03T16:59:59Z', 119, '/cd119.json', 'Member of 37 in the 119th'],
    ['2027-01-04T12:00:00Z', 119, '/cd119.json', 'Member of 37 in the 119th'],
    ['2027-01-04T12:00:00Z', 120, '/cd120.json', 'Member of 10 in the 120th'],
  ])('at %s with members of the %sth draws %s', async (now, congress, file, member) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
    getAllCurrentMembers.mockResolvedValue(listOf(congress))
    render(<HelmetProvider><MemoryRouter><DistrictMap /></MemoryRouter></HelmetProvider>)
    await waitFor(() => {
      fireEvent.click(screen.getByTestId('austin'))
      expect(screen.getAllByText(new RegExp(member)).length).toBeGreaterThan(0)
    })
    expect(drawn.from).toBe(file)
  })
})

it('an open district closes when the Congress changes, on a page nobody touches', async () => {
  vi.useFakeTimers({ now: new Date('2027-01-03T16:59:58Z') })
  try {
    getAllCurrentMembers.mockResolvedValue(listOf(119))
    render(<HelmetProvider><MemoryRouter><EachCongress><DistrictMap /></EachCongress></MemoryRouter></HelmetProvider>)
    await act(async () => {})
    fireEvent.click(screen.getByTestId('austin'))
    expect(screen.getByText('Member of 37 in the 119th')).toBeTruthy()
    getAllCurrentMembers.mockResolvedValue(listOf(120))
    await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(drawn.from).toBe('/cd120.json')
    expect(screen.queryByText(/in the 119th/)).toBeNull()
  } finally { cleanup(); vi.useRealTimers() }
})

describe('the district lines', () => {
  it('has the same 435 seats and 6 delegate seats in both files', () => {
    const ids = [119, 120].map((congress) => districts(congress).map((d) => d.properties.GEOID).sort())
    expect(ids[1]).toHaveLength(441)
    expect(ids[1]).toEqual(ids[0])
    // A shape wound the wrong way would cover the whole globe.
    expect(districts(120).filter((d) => geoArea(d) > 1)).toEqual([])
  })

  // Answers from the Census geocoder on 2026-12-24, except Missouri: see shared/censusVintage.js.
  it.each([
    ['Austin', [-97.7431, 30.2672], '4837', '4810'],
    ['Nashville', [-86.7816, 36.1627], '4707', '4706'],
    ['Tampa', [-82.4572, 27.9506], '1214', '1212'],
    ['Kansas City', [-94.5786, 39.0997], '2905', '2905'],
    ['Columbia, Missouri', [-92.3341, 38.9517], '2904', '2904'],
    ['New Orleans', [-90.0715, 29.9511], '2202', '2202'],
  ])('puts %s in the right district before and after', (_, point, before, after) => {
    const at = (congress) => districts(congress).filter((d) => geoContains(d, point)).map((d) => d.properties.GEOID)
    expect(at(119)).toEqual([before])
    expect(at(120)).toEqual([after])
  })
})
