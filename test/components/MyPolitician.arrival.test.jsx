import '@testing-library/jest-dom/vitest'
// Value: protects=whoever only opens the site sees their people without another lookup, and what a lookup found stays with the
//     address it was made for;
//   fails_when=opening "/" sends the saved address to the Census or counts a lookup although the seat is known, a slow lookup
//     names its people for another address, or "Clear" leaves the address or a person behind;
//   why_new=the portal leads "/" here and keeps whom a lookup found (review of December 27, 2026); seam=services/district, measure
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ house: vi.fn(), senators: vi.fn(), geocode: vi.fn(), measure: vi.fn() }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'anna' }, loading: false }) }))
vi.mock('../../src/services/district', async (original) => ({ ...await original(), memberListNote: () => '', getHouseRepForDistrict: mocks.house, getSenatorsForState: mocks.senators, getCongressionalDistrict: mocks.geocode }))
vi.mock('../../src/services/memberTerms', () => ({ getServices: async () => new Map() }))
vi.mock('../../src/utils/measure', () => ({ measure: mocks.measure }))
import MyPolitician from '../../src/components/MyPolitician'
import { clearUserAddress, getRepresentatives, saveRepresentatives, saveUserAddress } from '../../src/services/userService'
import { getSeatedCongress } from '../../shared/congressCalendar.js'

const HOME = { street: '1 Main St', city: 'Seattle', state: 'WA', zip: '98101' }
const THERE = { street: '9 Lake Rd', city: 'Burlington', state: 'VT', zip: '05401' }
const JAYAPAL = { bioguideId: 'J000298', name: 'Jayapal, Pramila', chamber: 'house', state: 'WA', district: '7', party: 'Democratic' }
const CANTWELL = { bioguideId: 'C000127', name: 'Cantwell, Maria', chamber: 'senate', state: 'WA', party: 'Democratic' }
const known = () => saveRepresentatives({ people: [JAYAPAL, CANTWELL], congress: getSeatedCongress(), state: 'WA', district: '7' }, HOME, 'anna')
let go
function Elsewhere() { go = useNavigate(); return <Link to="/my-representative#address">the panel’s link</Link> }
const show = (state, search = '') => render(
  <HelmetProvider><MemoryRouter initialEntries={[{ pathname: '/my-representative', search, state }]}>
    <Routes><Route path="/my-representative" element={<MyPolitician />} /><Route path="*" element={<h1>Bills</h1>} /></Routes>
    <Elsewhere />
  </MemoryRouter></HelmetProvider>)
// A browser tells every other tab that something was stored.
const inAnotherTab = (change) => act(async () => { change(); window.dispatchEvent(new StorageEvent('storage')) })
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

  it('is no lookup either when they come back to that page', async () => {
    known()
    show({ arrived: true })
    await theirRep()
    for (const _ of [1, 2]) {
      act(() => go('/bills'))
      expect(screen.getByRole('heading', { name: 'Bills' })).toBeInTheDocument()
      act(() => go(-1))
      expect(await theirRep()).toBeInTheDocument()
    }
    expect(mocks.geocode).not.toHaveBeenCalled()
    expect(lookups()).toEqual([])
    // The menu's entry is one.
    act(() => go('/bills'))
    act(() => go('/my-representative'))
    await theirRep()
    await waitFor(() => expect(lookups()).toEqual(['lookup_first']))
  })

  it('names whoever holds the seat now, here and in the panel', async () => {
    known()
    mocks.house.mockResolvedValue({ ...JAYAPAL, bioguideId: 'N000001', name: 'Newcomer, Nora' })
    show({ arrived: true })
    expect(await screen.findByRole('heading', { level: 3, name: 'Nora Newcomer' })).toBeInTheDocument()
    await waitFor(() => expect(getRepresentatives(getSeatedCongress(), 'anna').people.map(({ name }) => name)).toEqual(['Newcomer, Nora', 'Cantwell, Maria']))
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

describe('another tab', () => {
  const field = () => document.querySelector('#street')

  it('clears the address: this page begins again, and nothing of it is left', async () => {
    show()
    await theirRep()
    await inAnotherTab(() => clearUserAddress('anna'))
    expect(screen.getByRole('heading', { level: 1, name: 'Find Your Representatives' })).toBeInTheDocument()
    expect(field()).toBeVisible()
    expect(field()).toHaveValue('')
    expect(document.body).not.toHaveTextContent(/Main St|Jayapal/)
  })

  it('clears it while this one is looking it up: nobody is shown or kept', async () => {
    let answer
    mocks.geocode.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    show()
    await inAnotherTab(() => clearUserAddress('anna'))
    await act(async () => { answer({ state: 'WA', district: '7' }) })
    expect(document.body).not.toHaveTextContent(/Main St|Jayapal/)
    expect([stored(), lookups()]).toEqual(['{}', []])
  })

  it('looks up another address: this page shows that one, without a lookup of its own', async () => {
    show()
    await theirRep()
    const balint = { ...JAYAPAL, bioguideId: 'B001318', name: 'Balint, Becca', state: 'VT', district: '0' }
    mocks.house.mockResolvedValue(balint)
    // The address is stored before anybody is found.
    await inAnotherTab(() => saveUserAddress(THERE, 'anna'))
    expect(await theirRep()).toBeInTheDocument()
    await inAnotherTab(() => saveRepresentatives({ people: [balint], congress: getSeatedCongress(), state: 'VT', district: '0' }, THERE, 'anna'))
    expect(await screen.findByRole('heading', { level: 3, name: 'Becca Balint' })).toBeInTheDocument()
    expect(document.body).toHaveTextContent('Representing 9 Lake Rd, Burlington, VT 05401')
    expect(field()).toHaveValue('9 Lake Rd')
    expect(mocks.geocode).toHaveBeenCalledTimes(1)
    expect(lookups()).toEqual(['lookup_first'])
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

  // Somebody who comes from a letter of the lookup study: the lookup has to know (services/lookupPilot.js).
  it('says on the way to that lookup who comes from the study', () => {
    show(undefined, '?from=pilot-update')
    expect(screen.getByRole('link', { name: 'Look up a ZIP code or another address' })).toHaveAttribute('href', '/find-my-representative?from=pilot-update')
  })

  it('keeps a letter that somebody is writing, whatever they look up', async () => {
    localStorage.clear()
    show()
    const message = () => screen.getByRole('textbox', { name: 'Your message' })
    fireEvent.change(message(), { target: { value: 'My own words.' } })
    const to = screen.getByRole('combobox', { name: 'Senator' }).value
    for (const [id, value] of [['street', '1 Main St'], ['state', 'WA']]) fireEvent.change(document.querySelector(`#${id}`), { target: { value } })
    fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))
    expect(message()).toHaveValue('My own words.')
    await theirRep()
    expect(message()).toHaveValue('My own words.')
    expect(screen.getByRole('combobox', { name: 'Senator' })).toHaveValue(to)
    fireEvent.change(message(), { target: { value: 'My own words, and more.' } })
    expect(mocks.measure.mock.calls.filter(([name]) => name === 'draft_opened')).toHaveLength(1)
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
