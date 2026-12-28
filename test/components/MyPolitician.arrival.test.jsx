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
import { clearUserAddress, getSeat, saveSeat, saveUserAddress } from '../../src/services/userService'
import { getSeatedCongress } from '../../shared/congressCalendar.js'

const HOME = { street: '1 Main St', city: 'Seattle', state: 'WA', zip: '98101' }
const THERE = { street: '9 Lake Rd', city: 'Burlington', state: 'VT', zip: '05401' }
const JAYAPAL = { bioguideId: 'J000298', name: 'Jayapal, Pramila', chamber: 'house', state: 'WA', district: '7', party: 'Democratic' }
const CANTWELL = { bioguideId: 'C000127', name: 'Cantwell, Maria', chamber: 'senate', state: 'WA', party: 'Democratic' }
const NOW = getSeatedCongress()
const known = () => saveSeat({ congress: NOW, state: 'WA', district: '7', asked: Date.now() - 1000 }, HOME, 'anna')
let go
function Elsewhere() { go = useNavigate(); return <Link to="/my-representative#address">the panel’s link</Link> }
const show = (state, search = '', hash = '') => render(
  <HelmetProvider><MemoryRouter initialEntries={[{ pathname: '/my-representative', search, hash, state }]}>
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

  it('keeps no seat when nobody could tell the district, so the next time asks again', async () => {
    mocks.geocode.mockResolvedValue(null)
    show({ arrived: true })
    await waitFor(() => expect(lookups()).toEqual(['lookup_first']))
    expect(getSeat(NOW, 'anna')).toBeNull()
  })

  // A page that opened with an older seat is still reading the list of members when another tab has looked the address up anew.
  it('changes nothing of the seat that another tab has found meanwhile', async () => {
    known()
    let answer
    mocks.senators.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    show({ arrived: true })
    saveSeat({ congress: NOW, state: 'WA', district: '8' }, HOME, 'anna')
    await act(async () => { answer([CANTWELL]) })
    await theirRep()
    expect(getSeat(NOW, 'anna').district).toBe('8')
  })

  it.each([
    ['My reps itself is a lookup', undefined, known],
    ['so is the first time, with nothing to go by', { arrived: true }, () => {}],
    ['and a new Congress', { arrived: true }, () => saveSeat({ congress: NOW - 1, state: 'WA', district: '7' }, HOME, 'anna')],
  ])('%s', async (_, state, before) => {
    before()
    show(state)
    expect(await theirRep()).toBeInTheDocument()
    expect(mocks.geocode).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(lookups()).toEqual(['lookup_first']))
    // The seat is kept, and never who holds it.
    expect(getSeat(NOW, 'anna')).toEqual({ congress: NOW, state: 'WA', district: '7', asked: expect.any(Number) })
    expect(stored()).not.toMatch(/Jayapal|Cantwell/)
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
    expect(getSeat(NOW, 'anna')).toBeNull()
    expect(stored()).toContain('9 Lake Rd')
    expect(stored()).not.toMatch(/seat|1 Main St/)
  })

  it('goes with "Clear", and the address with it', async () => {
    known()
    show({ arrived: true })
    await theirRep()
    fireEvent.click(screen.getByRole('button', { name: 'Clear', hidden: true }))
    expect(stored()).not.toMatch(/seat|Main St|98101|"WA"/)
    // The same address again begins with nobody.
    saveUserAddress(HOME, 'anna')
    expect(getSeat(NOW, 'anna')).toBeNull()
  })

  it('goes with another address, also when the lookup of that one fails', () => {
    known()
    saveUserAddress(THERE, 'anna')
    expect(stored()).not.toMatch(/seat|1 Main St/)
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
    mocks.senators.mockResolvedValue([])
    // The address is stored before anybody is found: nobody of the one before stays with it.
    await inAnotherTab(() => saveUserAddress(THERE, 'anna'))
    expect(document.body).not.toHaveTextContent(/1 Main St|Jayapal/)
    expect(field()).toHaveValue('9 Lake Rd')
    await inAnotherTab(() => saveSeat({ congress: NOW, state: 'VT', district: '0' }, THERE, 'anna'))
    expect(await screen.findByRole('heading', { level: 3, name: 'Becca Balint' })).toBeInTheDocument()
    expect(document.body).toHaveTextContent('Representing 9 Lake Rd, Burlington, VT 05401')
    expect(field()).toHaveValue('9 Lake Rd')
    expect(mocks.geocode).toHaveBeenCalledTimes(1)
    expect(lookups()).toEqual(['lookup_first'])
  })
})

// The letter on a bill's or a member's page keeps a ZIP code and its state, without a street (TellYourRep.jsx).
describe('another tab, and only a ZIP code', () => {
  const zip = { state: 'VT', zip: '05401' }
  const values = () => ['street', 'city', 'state', 'zip'].map((id) => document.querySelector(`#${id}`).value)

  it('goes with "Clear"', async () => {
    saveUserAddress(zip, 'anna')
    show()
    expect(values()).toEqual(['', '', 'VT', '05401'])
    await inAnotherTab(() => clearUserAddress('anna'))
    expect(values()).toEqual(['', '', '', ''])
  })

  it('takes the place of the address before, and nobody of that one stays', async () => {
    show()
    await theirRep()
    await inAnotherTab(() => saveUserAddress(zip, 'anna'))
    expect(values()).toEqual(['', '', 'VT', '05401'])
    expect(document.body).not.toHaveTextContent(/Main St|Seattle|Jayapal/)
  })
})

// Two tabs can look the same address up. The answer to the newer question counts, whichever comes last.
describe('another tab, and the same address', () => {
  const found = (district, asked) => saveSeat({ congress: NOW, state: 'WA', district, asked }, HOME, 'anna')
  const waiting = () => {
    let answer
    mocks.geocode.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    show()
    return (district) => act(async () => { answer(district && { state: 'WA', district }) })
  }

  it('has asked later: its answer is kept and shown here, also when this one comes last', async () => {
    const answer = waiting()
    await inAnotherTab(() => found('8', Date.now() + 1000))
    expect(mocks.house).not.toHaveBeenCalled()
    await answer('7')
    await theirRep()
    expect(mocks.house.mock.calls).toEqual([['WA', '8']])
    expect(getSeat(NOW, 'anna').district).toBe('8')
    expect(lookups()).toEqual(['lookup_first'])
  })

  it('has asked later: this one does not take its answer away when it finds no district', async () => {
    const answer = waiting()
    await inAnotherTab(() => found('8', Date.now() + 1000))
    await answer(null)
    await theirRep()
    expect(getSeat(NOW, 'anna').district).toBe('8')
    expect(screen.queryByText(/couldn't determine/)).not.toBeInTheDocument()
  })

  // The older question is answered last, after the newer one has found nothing.
  it('has asked later and found no district: an older answer does not come back', async () => {
    const answer = waiting()
    await inAnotherTab(() => found(null, Date.now() + 1000))
    await answer('7')
    expect(await screen.findByText(/couldn't determine your House district/)).toBeInTheDocument()
    expect(mocks.house).not.toHaveBeenCalled()
    expect(getSeat(NOW, 'anna')).toBeNull()
    // The next visit asks again.
    cleanup()
    mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
    vi.setSystemTime(Date.now() + 5000)
    show({ arrived: true })
    await theirRep()
    vi.useRealTimers()
    expect(getSeat(NOW, 'anna').district).toBe('7')
  })

  it('finds no district any more: this page shows nobody for the House either', async () => {
    known()
    show({ arrived: true })
    await theirRep()
    await inAnotherTab(() => found(null, Date.now()))
    expect(await screen.findByText(/couldn't determine your House district/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 3, name: 'Pramila Jayapal' })).not.toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 3, name: 'Maria Cantwell' })).toBeInTheDocument()
    expect(mocks.geocode).not.toHaveBeenCalled()
    expect(lookups()).toEqual([])
  })

  it('has asked before: the answer of this one is kept', async () => {
    const answer = waiting()
    await inAnotherTab(() => found('8', Date.now() - 1000))
    await answer('7')
    await theirRep()
    expect(getSeat(NOW, 'anna').district).toBe('7')
  })

  it('finds another district: this page shows who holds that seat', async () => {
    known()
    show({ arrived: true })
    await theirRep()
    await inAnotherTab(() => found('8', Date.now()))
    await theirRep()
    expect(mocks.house).toHaveBeenLastCalledWith('WA', '8')
    expect(mocks.geocode).not.toHaveBeenCalled()
  })

  it('stores something else: nobody is read again', async () => {
    known()
    show({ arrived: true })
    await theirRep()
    await inAnotherTab(() => localStorage.setItem('bw-theme', 'dark'))
    expect(mocks.house).toHaveBeenCalledTimes(1)
  })
})

describe('a lookup that finds no district', () => {
  it('takes the seat of the one before away, for this page and for the next', async () => {
    known()
    mocks.geocode.mockResolvedValue(null)
    show()
    expect(await screen.findByText(/couldn't determine your House district/)).toBeInTheDocument()
    await waitFor(() => expect(lookups()).toEqual(['lookup_first']))
    expect(getSeat(NOW, 'anna')).toBeNull()
    await inAnotherTab(() => localStorage.setItem('bw-theme', 'dark'))
    expect(screen.getByText(/couldn't determine your House district/)).toBeInTheDocument()
    expect(mocks.house).not.toHaveBeenCalled()
  })
})

// At noon on January 3 the district can have other lines, and somebody else holds it.
describe('a new Congress', () => {
  beforeEach(() => vi.useFakeTimers({ now: new Date('2027-01-03T16:59:30Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] }))
  afterEach(() => vi.useRealTimers())
  const noon = () => act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  const seat = () => saveSeat({ congress: 119, state: 'WA', district: '7', asked: 1 }, HOME, 'anna')

  it.each([
    ['while the list of members is read', { arrived: true }, seat, mocks.house, JAYAPAL],
    ['while the Census looks', undefined, () => {}, mocks.geocode, { state: 'WA', district: '7' }],
  ])('begins %s: nobody is shown for the old district', async (_, state, before, source, late) => {
    let answer
    before()
    source.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    show(state)
    await noon()
    await act(async () => { answer(late) })
    expect(screen.getByText(/A new Congress has begun/)).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent('Jayapal')
    expect(document.querySelector('.rep-skeleton')).toBeNull()
    expect([getSeat(120, 'anna'), lookups()]).toEqual([null, []])
  })

  // A computer that slept: the page has not heard of it when the answer comes.
  it('has begun and the page does not know it yet', async () => {
    let answer
    seat()
    mocks.house.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    show({ arrived: true })
    vi.setSystemTime(new Date('2027-01-03T17:00:03Z'))
    await act(async () => { answer(JAYAPAL) })
    expect(document.body).not.toHaveTextContent('Jayapal')
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.getByText(/A new Congress has begun/)).toBeInTheDocument()
  })
})

describe('"Change address" in the account panel', () => {
  it('is no lookup: with a seat it shows its people and the open form', async () => {
    known()
    show(undefined, '', '#address')
    await theirRep()
    expect(document.querySelector('#address').open).toBe(true)
    expect(mocks.geocode).not.toHaveBeenCalled()
    expect(lookups()).toEqual([])
  })

  it('without a seat it is the form with the address in it, until somebody sends it', async () => {
    show(undefined, '', '#address')
    expect(document.querySelector('#street')).toHaveValue('1 Main St')
    expect(mocks.geocode).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))
    await theirRep()
    expect(mocks.geocode).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(lookups()).toEqual(['lookup_first']))
    // It is done, as it is with a seat.
    expect(document.querySelector('#address').open).toBe(false)
  })

  // Submitting closes the form over the lookup. What is wrong stands in the form.
  it.each([['in a new tab', '#address'], ['on My reps itself', '']])('shows what is wrong with the new address, %s', async (_, hash) => {
    known()
    show(hash ? undefined : { arrived: true }, '', hash)
    await theirRep()
    if (!hash) fireEvent.click(screen.getByText('the panel’s link'))
    const form = document.querySelector('#address')
    expect(form.open).toBe(true)
    for (const street of ['2 Nowhere St', '3 Nowhere St']) {
      let answer
      mocks.geocode.mockReturnValue(new Promise((resolve) => { answer = resolve }))
      fireEvent.change(document.querySelector('#street'), { target: { value: street } })
      fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))
      expect(form.open).toBe(false)
      await act(async () => { answer(null) })
      await screen.findByRole('heading', { name: 'Maria Cantwell' })
      expect(screen.getByText(/couldn't determine your House district/)).toBeVisible()
    }
  })
})

describe('the other tools on My reps', () => {
  it('leads to the lookup by ZIP code, and begins a letter to their own senator', async () => {
    show()
    await theirRep()
    expect(screen.getByRole('link', { name: 'Look up a ZIP code or another address' })).toHaveAttribute('href', '/find-my-representative')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Senator' })).toHaveValue('C000127'))
    expect(screen.getByRole('textbox', { name: 'Your message' }).value).toMatch(/^Dear Senator Cantwell,/)
  })

  // Somebody who comes from a letter of the lookup study: the lookup has to know (services/lookupPilot.js).
  it('says on the way to that lookup who comes from the study', () => {
    show(undefined, '?from=pilot-update')
    expect(screen.getByRole('link', { name: 'Look up a ZIP code or another address' })).toHaveAttribute('href', '/find-my-representative?from=pilot-update')
  })

  it('does not go on writing to the senator of an address that is gone', async () => {
    show()
    await theirRep()
    fireEvent.click(screen.getByRole('button', { name: 'Clear', hidden: true }))
    expect(screen.getByRole('textbox', { name: 'Your message' }).value).not.toMatch(/Cantwell|Washington/)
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
