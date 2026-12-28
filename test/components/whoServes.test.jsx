import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'
import fixture from '../fixtures/memberService.json'
import { memberService } from '../../shared/memberService.js'

// Every page that offers members, for those who left, for delegates, and for
// the first days of a Congress, when not everybody is listed yet.

const mocks = vi.hoisted(() => ({
  note: vi.fn(), house: vi.fn(), senators: vi.fn(), geocode: vi.fn(), services: vi.fn(), byDistrict: vi.fn(), byAddress: vi.fn(),
  everybody: vi.fn(), zip: vi.fn(), favorites: vi.fn(), address: vi.fn(), track: vi.fn(),
}))
vi.mock('../../src/services/district', async (original) => ({
  ...await original(), memberListNote: mocks.note, getHouseRepForDistrict: mocks.house, getSenatorsForState: mocks.senators, getCongressionalDistrict: mocks.geocode, getDistrictFromAddress: mocks.zip,
}))
vi.mock('../../src/services/memberTerms', () => ({ getServices: mocks.services }))
vi.mock('../../src/services/myMembers', () => ({ findMembersForDistrict: mocks.byDistrict, findMembersForAddress: mocks.byAddress, getMemberContact: async () => ({}) }))
vi.mock('../../src/services/congress', () => ({ getAllCurrentMembers: mocks.everybody }))
vi.mock('../../src/services/userService', () => ({
  getUserAddress: mocks.address, getFavorites: mocks.favorites, saveUserAddress: vi.fn(), clearUserAddress: vi.fn(), saveRepresentatives: vi.fn(), holdAddress: vi.fn(), isFavorite: () => true, toggleFavorite: vi.fn(),
}))
vi.mock('@vercel/analytics', () => ({ track: mocks.track }))
vi.mock('react-simple-maps', () => ({ ComposableMap: ({ children }) => <svg>{children}</svg>, ZoomableGroup: ({ children }) => <g>{children}</g>, Geographies: () => null, Geography: () => null }))

import GuestRepresentativeLookup from '../../src/components/GuestRepresentativeLookup'
import MyPolitician from '../../src/components/MyPolitician'
import TellYourRep from '../../src/components/TellYourRep'
import AllPoliticians from '../../src/components/AllPoliticians'
import DistrictMap from '../../src/components/DistrictMap'
import EachCongress from '../../src/components/EachCongress'

const NOTE = 'The 120th Congress began January 3, 2027. We are still updating who serves in it.'
const cantwell = { bioguideId: 'C000127', name: 'Cantwell, Maria', chamber: 'senate', state: 'WA', party: 'Democratic' }
const HOME = { street: '1 Main St', city: 'Seattle', state: 'WA', zip: '98101' }
const show = (page, state) => render(<HelmetProvider><MemoryRouter initialEntries={[{ pathname: '/x', state }]}>{page}</MemoryRouter></HelmetProvider>)
const card = (name) => {
  const el = screen.getByRole('heading', { level: 3, name }).closest('.politician-card')
  return ['.card-role', '.card-location'].map((c) => el.querySelector(c).textContent)
}

beforeEach(() => {
  Object.values(mocks).forEach((f) => f.mockReset())
  mocks.note.mockReturnValue('')
  mocks.services.mockResolvedValue(new Map())
  mocks.favorites.mockReturnValue([])
  mocks.address.mockReturnValue(null)
  localStorage.clear()
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

describe('Find My Representative', () => {
  const lookUp = async (state) => {
    show(<GuestRepresentativeLookup />, { zipLookup: { city: 'Seattle', state, zip: '98101' } })
    fireEvent.change(screen.getByLabelText('Street address'), { target: { value: '1 Main St' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))
    await screen.findByRole('heading', { name: 'Your Representatives' })
  }

  it('says that a new Congress is still being filled in, and still counts the lookup', async () => {
    mocks.note.mockReturnValue(NOTE)
    mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
    mocks.byDistrict.mockResolvedValue([])
    await lookUp('WA')
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'official House lookup' })).toBeTruthy()
    expect(mocks.track).toHaveBeenCalledTimes(1)
  })

  it('has no note on any other day, and the right title for Puerto Rico', async () => {
    mocks.byDistrict.mockResolvedValue([{ bioguideId: 'H001103', name: 'Hernández, Pablo Jose', chamber: 'house', state: 'PR' }])
    await lookUp('PR')
    expect(screen.getByText('Resident Commissioner')).toBeTruthy()
    expect(screen.queryByText(/still updating/)).toBeNull()
  })
})

describe('My Representatives', () => {
  const open = async () => {
    mocks.address.mockReturnValue(HOME)
    mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
    show(<MyPolitician />)
    await waitFor(() => expect(mocks.track).toHaveBeenCalled())
  }

  it('says that a new Congress is still being filled in, when nobody was found and when somebody was', async () => {
    mocks.note.mockReturnValue(NOTE)
    mocks.house.mockResolvedValue(null)
    mocks.senators.mockResolvedValue([])
    await open()
    expect(await screen.findByText(NOTE)).toBeTruthy()
    expect(screen.queryByText(/No senators found/)).toBeNull()
    cleanup()
    mocks.senators.mockResolvedValue([cantwell])
    await open()
    expect(await screen.findByText(NOTE)).toBeTruthy()
    // The record files Cantwell under C; the page shows the name as people say it.
    expect(card('Maria Cantwell')).toEqual(['Senator', 'WA'])
  })

  it('says who among the saved favorites has left', async () => {
    const now = new Date('2026-12-25T15:00:00Z')
    const saved = [['Lindsey Graham', 'G000359', 'senate', 'SC'], ['Eleanor Holmes Norton', 'N000147', 'house', 'DC', 'Norton, Eleanor Holmes'], ['Kevin Hern', 'H001082', 'house', 'OK']]
    mocks.favorites.mockReturnValue(saved.map(([name, bioguideId, chamber, state, filed = name]) => ({ bioguideId, name: filed, party: 'Republican', state, chamber })))
    mocks.services.mockResolvedValue(new Map(saved.map(([name, id]) => [id, memberService(fixture.cases.find((c) => c.name.startsWith(name)).rows, now)])))
    show(<MyPolitician />)
    await waitFor(() => expect(card('Lindsey Graham')).toEqual(['Former Senator', 'SC']))
    expect(mocks.services).toHaveBeenCalledWith(['G000359', 'N000147', 'H001082'])
    expect(card('Eleanor Holmes Norton')).toEqual(['Delegate', 'DC'])
    // Saved while he was in the House.
    expect(card('Kevin Hern')).toEqual(['Senator', 'OK'])
  })

  it('claims nothing about a favorite while nobody can say', async () => {
    mocks.favorites.mockReturnValue([{ bioguideId: 'G000359', name: 'Lindsey Graham', party: 'Republican', state: 'SC', chamber: 'senate' }])
    show(<MyPolitician />)
    await waitFor(() => expect(mocks.services).toHaveBeenCalled())
    expect(card('Lindsey Graham')).toEqual(['U.S. Senate', 'SC'])
  })
})

describe('the letter tool', () => {
  const context = { kind: 'bill', ref: 'bill:119-hr-1', label: 'H.R. 1' }
  const open = async () => {
    mocks.address.mockReturnValue(HOME)
    render(<TellYourRep context={context} />)
    fireEvent.click(screen.getByRole('button', { name: 'Write to your representative about this' }))
    await waitFor(() => expect(mocks.byAddress).toHaveBeenCalled())
  }

  it('says that a new Congress is still being filled in, when nobody was found and when somebody was', async () => {
    mocks.note.mockReturnValue(NOTE)
    mocks.byAddress.mockResolvedValue({ state: 'WA', district: '7', members: [] })
    await open()
    expect((await screen.findByRole('alert')).textContent).toBe(NOTE)
    cleanup()
    mocks.byAddress.mockResolvedValue({ state: 'WA', district: '7', members: [cantwell] })
    await open()
    expect(await screen.findByText(NOTE)).toBeTruthy()
    expect(screen.getAllByRole('radio')).toHaveLength(1)
    expect(screen.getByText('Sen. Maria Cantwell')).toBeTruthy()
  })

  it('still points to the ZIP code when it is wrong', async () => {
    mocks.note.mockReturnValue(NOTE)
    mocks.byAddress.mockResolvedValue(null)
    await open()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Check the ZIP code/)
  })

  it('has the right titles for a delegate and the Resident Commissioner', async () => {
    mocks.byAddress.mockResolvedValue({ state: 'DC', district: '0', members: [
      { bioguideId: 'N000147', name: 'Norton, Eleanor Holmes', chamber: 'house', state: 'DC', district: null },
      { bioguideId: 'H001103', name: 'Hernández, Pablo Jose', chamber: 'house', state: 'PR', district: null },
    ] })
    await open()
    expect(await screen.findByText('Del. Eleanor Holmes Norton')).toBeTruthy()
    expect(screen.getByText('Resident Commissioner Pablo Jose Hernández')).toBeTruthy()
    const letter = () => screen.getByRole('textbox', { name: /Your message/ }).value
    expect(letter()).toMatch(/^Dear Delegate Norton,/)
    fireEvent.click(screen.getAllByRole('radio')[1])
    expect(letter()).toMatch(/^Dear Resident Commissioner Hernández,/)
  })
})

describe('a lookup that is open when the Congress changes', () => {
  const AGAIN = 'A new Congress has begun. Look again to see who represents you now.'
  const turn = () => {
    vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  }
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T16:59:50Z') }) })

  it('no longer offers the people it found, keeps what was typed and counts nothing', async () => {
    mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
    mocks.byDistrict.mockResolvedValue([cantwell])
    show(<GuestRepresentativeLookup />, { zipLookup: { city: 'Seattle', state: 'WA', zip: '98101' } })
    fireEvent.change(screen.getByLabelText('Street address'), { target: { value: '1 Main St' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))
    await screen.findByText(/Maria Cantwell/)
    expect(mocks.track).toHaveBeenCalledTimes(1)
    turn()
    expect(screen.queryByText(/Maria Cantwell/)).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe(AGAIN)
    expect(screen.getByLabelText('Street address').value).toBe('1 Main St')
    expect(mocks.track).toHaveBeenCalledTimes(1)
  })

  it('leaves the address form under a ZIP answer as the reader left it', async () => {
    mocks.byDistrict.mockResolvedValue([cantwell])
    mocks.zip.mockResolvedValue({ state: 'WA', city: 'Seattle' })
    show(<GuestRepresentativeLookup />)
    fireEvent.change(screen.getByLabelText('ZIP code'), { target: { value: '98101' } })
    fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))
    await screen.findByText(/Maria Cantwell/)
    fireEvent.change(screen.getByLabelText('Street address'), { target: { value: '1 Main St' } })
    turn()
    expect(screen.queryByText(/Maria Cantwell/)).toBeNull()
    expect(screen.getByRole('alert').textContent).toBe(AGAIN)
    expect(screen.getByLabelText('Street address').value).toBe('1 Main St')
  })

  it('does the same on the saved page, and asks again who of the favorites serves', async () => {
    mocks.address.mockReturnValue(HOME)
    mocks.favorites.mockReturnValue([cantwell])
    mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
    mocks.house.mockResolvedValue(null)
    mocks.senators.mockResolvedValue([{ ...cantwell, name: 'Murray, Patty', bioguideId: 'M001111' }])
    show(<MyPolitician />)
    // Not her line in the list of senators to write to, further down on the page.
    await screen.findByRole('heading', { name: 'Patty Murray' })
    expect(mocks.track).toHaveBeenCalledTimes(1)
    turn()
    expect(screen.queryByRole('heading', { name: 'Patty Murray' })).toBeNull()
    expect(screen.getByText(AGAIN)).toBeTruthy()
    await waitFor(() => expect(mocks.services).toHaveBeenCalledTimes(2))
    expect(mocks.track).toHaveBeenCalledTimes(1)
  })
})

describe('the members list and the map', () => {
  const senate = (count) => Array.from({ length: count }, (_, i) => ({ bioguideId: `S${String(i).padStart(6, '0')}`, name: `Senator, ${i}`, chamber: 'senate', state: 'WA', party: 'D', congress: 120 }))
  const open = async (page, members) => {
    mocks.everybody.mockImplementation(async (onBatch) => { onBatch?.(members, true); return members })
    const { container } = show(page)
    await waitFor(() => expect(container.querySelector('.loading-spinner')).toBeNull())
    return container
  }

  it('show the note, and no empty seats, while a new Congress is still being filled in', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T18:00:00Z') })
    const list = await open(<AllPoliticians />, senate(67))
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(list.querySelector('.composition')).toBeNull()
    expect(list.textContent).not.toMatch(/Vacant|empty/)
    expect(list.querySelectorAll('.member-card').length).toBeGreaterThan(0)
    cleanup()
    await open(<DistrictMap />, senate(67))
    expect(screen.getByText(NOTE)).toBeTruthy()
  })

  it.each([
    ['once it is whole', '2027-01-05T18:00:00Z', 538],
    ['in the middle of a Congress', '2026-12-25T18:00:00Z', 67],
  ])('are as they were %s', async (_, now, count) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
    const list = await open(<AllPoliticians />, senate(count))
    expect(list.querySelector('.composition')).toBeTruthy()
    expect(screen.queryByText(/still updating/)).toBeNull()
    cleanup()
    await open(<DistrictMap />, senate(count))
    expect(screen.queryByText(/still updating/)).toBeNull()
  })

  it.each([['the members list', <AllPoliticians />], ['the map', <EachCongress><DistrictMap /></EachCongress>]])('%s asks again when the new Congress begins on a page left open', async (_, page) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T16:59:00Z') })
    await open(page, senate(100))
    expect(mocks.everybody).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date('2027-01-03T17:00:00Z'))
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(mocks.everybody).toHaveBeenCalledTimes(2))
  })
})
