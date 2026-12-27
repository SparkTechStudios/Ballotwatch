import '@testing-library/jest-dom/vitest'
// Value: protects=the street address somebody saved, from the next account at the same computer;
//   fails_when=My reps, a favorite or a letter shows one account what another one saved, or what was saved before accounts were kept apart;
//   why_new=the browser kept one address for everybody who used it, and My reps prints it (review of December 27, 2026); seam=localStorage, lookups
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ auth: { user: null, loading: false }, members: vi.fn(), geocode: vi.fn(), house: vi.fn() }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => mocks.auth }))
vi.mock('../../src/services/district', async (original) => ({ ...await original(), memberListNote: () => '', getHouseRepForDistrict: mocks.house, getSenatorsForState: async () => [], getCongressionalDistrict: mocks.geocode }))
vi.mock('../../src/services/memberTerms', () => ({ getServices: async () => new Map() }))
vi.mock('../../src/services/myMembers', () => ({ findMembersForAddress: mocks.members, getMemberContact: async () => ({}) }))
vi.mock('@vercel/analytics', () => ({ track: vi.fn() }))
import MyPolitician from '../../src/components/MyPolitician'
import TellYourRep from '../../src/components/TellYourRep'
import { getFavorites, getUserAddress, giveOldDataAnOwner, saveUserAddress, toggleFavorite } from '../../src/services/userService'

const ANNA = { id: 'anna', email: 'anna@example.com' }
const BEN = { id: 'ben', email: 'ben@example.com' }
const HOME = { street: '12 Elm St', city: 'Seattle', state: 'WA', zip: '98101' }
const REP = { bioguideId: 'J000298', name: 'Jayapal, Pramila', chamber: 'house', state: 'WA', district: '7', party: 'Democratic' }
const signIn = (user) => { mocks.auth = { user, loading: false } }
const session = (user) => localStorage.setItem('sb-abc-auth-token', JSON.stringify({ user }))

beforeEach(() => {
  signIn(null)
  mocks.members.mockClear()
  mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
  mocks.house.mockResolvedValue(REP)
  mocks.members.mockResolvedValue({ state: 'WA', district: '7', members: [REP] })
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks() })

describe('My reps, with two accounts at one computer', () => {
  const page = () => <HelmetProvider><MemoryRouter><MyPolitician /></MemoryRouter></HelmetProvider>

  it('shows each account its own address, people and favorites', async () => {
    saveUserAddress(HOME, ANNA.id)
    toggleFavorite(REP, ANNA.id)
    signIn(ANNA)
    const { container, rerender } = render(page())
    expect((await screen.findAllByRole('heading', { name: 'Pramila Jayapal' })).length).toBeGreaterThan(0)
    expect(container).toHaveTextContent('12 Elm St')

    // The same open page, after another account signs in.
    signIn(BEN)
    rerender(page())
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Find Your Representatives')
    expect(container).not.toHaveTextContent(/Elm|98101|Jayapal|Favorites/)
    expect([...container.querySelectorAll('input')].map((input) => input.value).join('')).toBe('')

    // And back: nothing of the first account is lost.
    signIn(ANNA)
    rerender(page())
    expect((await screen.findAllByRole('heading', { name: 'Pramila Jayapal' })).length).toBeGreaterThan(0)
  })

  it('does not take over what a visitor typed into a letter', () => {
    saveUserAddress(HOME)
    signIn(BEN)
    expect(render(page()).container).not.toHaveTextContent('Elm')
  })
})

describe('what was saved before accounts were kept apart', () => {
  const old = JSON.stringify({ address: HOME, favorites: [REP] })

  it('goes to the account that is signed in when the new version starts', () => {
    localStorage.setItem('userData', old)
    session(ANNA)
    giveOldDataAnOwner()
    expect(getUserAddress(ANNA.id)).toEqual(HOME)
    expect(getFavorites(ANNA.id)).toHaveLength(1)
    expect(localStorage.getItem('userData')).toBeNull()
    // Once: another account that signs in later gets nothing.
    session(BEN)
    giveOldDataAnOwner()
    expect(getUserAddress(BEN.id)).toBeNull()
  })

  it.each([[null], ['{}'], ['broken']])('is kept, and shown to nobody, when nobody is signed in then (stored session: %s)', (left) => {
    localStorage.setItem('userData', old)
    if (left) localStorage.setItem('sb-abc-auth-token', left)
    giveOldDataAnOwner()
    session(BEN)
    giveOldDataAnOwner()
    expect(getUserAddress(BEN.id)).toBeNull()
    expect(getUserAddress()).toBeNull()
    expect(localStorage.getItem('userData:unclaimed')).toBe(old)
  })

  it('stays as it is when it cannot be read or stored', () => {
    localStorage.setItem('userData', 'broken')
    giveOldDataAnOwner()
    expect(localStorage.getItem('userData')).toBe('broken')
    localStorage.setItem('userData', old)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    giveOldDataAnOwner()
    expect(localStorage.getItem('userData')).toBe(old)
  })
})

describe('a letter, with two accounts at one computer', () => {
  const context = { kind: 'vote', ref: 'vote:119-house-2-295', title: 'On Passage', sourceUrl: 'https://clerk.house.gov/Votes/2026295', href: '/vote/119/house/2/295', chamber: 'house', date: '2026-09-03', result: 'Passed', memberVotes: {} }
  const letter = () => <TellYourRep context={context} />
  const toggle = () => fireEvent.click(document.querySelector('.tyr-toggle'))
  const typed = () => [...document.querySelectorAll('.tyr input:not([type="radio"]), .tyr textarea')].map((el) => el.value).join('|')

  it('starts anew for the next account', async () => {
    saveUserAddress(HOME, ANNA.id)
    signIn(ANNA)
    const { rerender } = render(letter())
    toggle()
    fireEvent.change(await screen.findByLabelText('Your message'), { target: { value: 'I live at 12 Elm St.' } })
    toggle()
    signIn(BEN)
    rerender(letter())
    toggle()
    await waitFor(() => expect(document.querySelector('.tyr input')).not.toBeNull())
    expect(typed()).not.toMatch(/Elm|98101/)
    expect(document.body).not.toHaveTextContent('Jayapal')
  })

  it('stays while its writer signs in, and keeps the place they gave', async () => {
    const { rerender } = render(letter())
    toggle()
    fireEvent.change(await screen.findByLabelText(/ZIP/), { target: { value: '98101' } })
    fireEvent.submit(document.querySelector('.tyr form'))
    fireEvent.change(await screen.findByLabelText('Your message'), { target: { value: 'My own words' } })
    toggle()
    signIn(ANNA)
    rerender(letter())
    toggle()
    expect(screen.getByLabelText('Your message')).toHaveValue('My own words')
  })

  it('waits for the session before it says that nothing is saved', async () => {
    saveUserAddress(HOME, ANNA.id)
    mocks.auth = { user: null, loading: true }
    const { rerender } = render(letter())
    toggle()
    signIn(ANNA)
    rerender(letter())
    await waitFor(() => expect(mocks.members).toHaveBeenCalledWith(HOME))
  })
})
