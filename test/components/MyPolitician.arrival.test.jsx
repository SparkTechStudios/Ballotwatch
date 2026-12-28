import '@testing-library/jest-dom/vitest'
// Value: protects=whoever only opens the site sees their people without another lookup, and what a lookup found stays with the
//     address it was made for;
//   fails_when=opening "/" sends the saved address to the Census or counts a lookup although the seat is known, a slow lookup
//     names its people for another address, or "Clear" leaves the address or a person behind;
//   why_new=the portal leads "/" here and keeps whom a lookup found (review of December 27, 2026); seam=services/district, measure
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { Link, MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ house: vi.fn(), senators: vi.fn(), geocode: vi.fn(), measure: vi.fn() }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'anna' }, loading: false }) }))
vi.mock('../../src/services/district', async (original) => ({ ...await original(), memberListNote: () => '', getHouseRepForDistrict: mocks.house, getSenatorsForState: mocks.senators, getCongressionalDistrict: mocks.geocode }))
vi.mock('../../src/services/memberTerms', () => ({ getServices: async () => new Map() }))
vi.mock('../../src/utils/measure', () => ({ measure: mocks.measure }))
import MyPolitician from '../../src/components/MyPolitician'
import { getRepresentatives, saveRepresentatives, saveUserAddress } from '../../src/services/userService'
import { getSeatedCongress } from '../../shared/congressCalendar.js'

const HOME = { street: '1 Main St', city: 'Seattle', state: 'WA', zip: '98101' }
const THERE = { street: '9 Lake Rd', city: 'Burlington', state: 'VT', zip: '05401' }
const JAYAPAL = { bioguideId: 'J000298', name: 'Jayapal, Pramila', chamber: 'house', state: 'WA', district: '7', party: 'Democratic' }
const CANTWELL = { bioguideId: 'C000127', name: 'Cantwell, Maria', chamber: 'senate', state: 'WA', party: 'Democratic' }
const known = () => saveRepresentatives({ people: [JAYAPAL, CANTWELL], congress: getSeatedCongress(), state: 'WA', district: '7' }, HOME, 'anna')
const show = (state) => render(<HelmetProvider><MemoryRouter initialEntries={[{ pathname: '/my-representative', state }]}><MyPolitician /><Link to="/my-representative#address">the panel’s link</Link></MemoryRouter></HelmetProvider>)
const theirRep = () => screen.findByRole('heading', { level: 3, name: 'Pramila Jayapal' })
const stored = () => localStorage.getItem('userData:anna') || ''
const lookups = () => mocks.measure.mock.calls.map(([name]) => name).filter((name) => name.startsWith('lookup_'))

beforeEach(() => {
  Object.values(mocks).forEach((f) => f.mockReset())
  mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
  mocks.house.mockResolvedValue(JAYAPAL)
  mocks.senators.mockResolvedValue([CANTWELL])
  vi.spyOn(console, 'log').mockImplementation(() => {})
  saveUserAddress(HOME, 'anna')
})
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

describe('opening the site, signed in', () => {
  it('shows the people of the last lookup, and asks nobody where the address lies', async () => {
    known()
    show({ arrived: true })
    expect(await theirRep()).toBeInTheDocument()
    expect(mocks.house).toHaveBeenCalledWith('WA', '7')
    expect(mocks.geocode).not.toHaveBeenCalled()
    expect(lookups()).toEqual([])
  })

  it.each([
    ['My reps itself is a lookup', undefined, known],
    ['so is the first time, with nothing to go by', { arrived: true }, () => {}],
    ['and a new Congress', { arrived: true }, () => saveRepresentatives({ people: [JAYAPAL], congress: getSeatedCongress() - 1, state: 'WA', district: '7' }, HOME, 'anna')],
  ])('%s', async (_, state, before) => {
    before()
    show(state)
    expect(await theirRep()).toBeInTheDocument()
    expect(mocks.geocode).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(lookups()).toEqual(['lookup_first']))
    expect(getRepresentatives(getSeatedCongress(), 'anna')).toMatchObject({ state: 'WA', district: '7', people: [{ bioguideId: 'J000298' }, { bioguideId: 'C000127' }] })
  })
})

describe('what a lookup found', () => {
  it('is not kept for an address that another tab saved meanwhile', async () => {
    let answer
    mocks.geocode.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    show()
    saveUserAddress(THERE, 'anna')
    await act(async () => { answer({ state: 'WA', district: '7' }) })
    expect(await theirRep()).toBeInTheDocument()
    expect(getRepresentatives(getSeatedCongress(), 'anna')).toBeNull()
    expect(stored()).toContain('9 Lake Rd')
    expect(stored()).not.toMatch(/Jayapal|1 Main St/)
  })

  it('goes with "Clear", and the address with it', async () => {
    known()
    show({ arrived: true })
    await theirRep()
    fireEvent.click(screen.getByRole('button', { name: 'Clear', hidden: true }))
    expect(stored()).not.toMatch(/Jayapal|Main St|98101|"WA"/)
    // The same address again begins with nobody.
    saveUserAddress(HOME, 'anna')
    expect(getRepresentatives(getSeatedCongress(), 'anna')).toBeNull()
  })

  it('goes with another address, also when the lookup of that one fails', () => {
    known()
    saveUserAddress(THERE, 'anna')
    expect(stored()).not.toMatch(/Jayapal|1 Main St/)
  })
})

describe('the other tools on My reps', () => {
  it('leads to the lookup by ZIP code, and begins a letter to their own senator', async () => {
    show()
    await theirRep()
    expect(screen.getByRole('link', { name: 'Look up a ZIP code or another address' })).toHaveAttribute('href', '/find-my-representative')
    expect(screen.getByRole('combobox', { name: 'Senator' })).toHaveValue('C000127')
    expect(screen.getByRole('textbox', { name: 'Your message' }).value).toMatch(/^Dear Senator Cantwell,/)
  })

  it('opens the form from the account panel, however often', async () => {
    show()
    await theirRep()
    const form = document.querySelector('details.address-change')
    for (const _ of [1, 2]) {
      fireEvent.click(screen.getByText('the panel’s link'))
      expect(form.open).toBe(true)
      form.open = false
    }
  })
})
