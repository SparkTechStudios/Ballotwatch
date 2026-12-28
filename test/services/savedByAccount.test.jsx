import '@testing-library/jest-dom/vitest'
// Value: protects=the street address somebody saved, from the next account at the same computer;
//   fails_when=My reps, a favorite or a letter shows one account what another one saved, or what was saved before accounts were kept apart;
//   why_new=the browser kept one address for everybody who used it, and My reps prints it (review of December 27, 2026); seam=localStorage, lookups
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { BrowserRouter, MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ auth: { user: null, loading: false }, members: vi.fn(), geocode: vi.fn(), house: vi.fn() }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => mocks.auth }))
vi.mock('../../src/services/district', async (original) => ({ ...await original(), memberListNote: () => '', getHouseRepForDistrict: mocks.house, getSenatorsForState: async () => [], getCongressionalDistrict: mocks.geocode }))
vi.mock('../../src/services/memberTerms', () => ({ getServices: async () => new Map() }))
vi.mock('../../src/services/myMembers', () => ({ findMembersForAddress: mocks.members, findMembersForDistrict: async () => [REP], getMemberContact: async () => ({}) }))
vi.mock('@vercel/analytics', () => ({ track: vi.fn() }))
vi.mock('@vercel/analytics/react', () => ({ Analytics: () => null }))
import App from '../../src/App'
import TellYourRep from '../../src/components/TellYourRep'
import { getFavorites, getUserAddress, giveOldDataAnOwner, saveUserAddress, toggleFavorite } from '../../src/services/userService'
import { useReaderTurn } from '../../src/utils/useReaderTurn'
import { track } from '@vercel/analytics'

const ANNA = { id: 'anna', email: 'anna@example.com' }
const BEN = { id: 'ben', email: 'ben@example.com' }
const HOME = { street: '12 Elm St', city: 'Seattle', state: 'WA', zip: '98101' }
const REP = { bioguideId: 'J000298', name: 'Jayapal, Pramila', chamber: 'house', state: 'WA', district: '7', party: 'Democratic' }
const signIn = (user) => { mocks.auth = { user, loading: false } }
const session = (user) => localStorage.setItem('sb-abc-auth-token', JSON.stringify({ user }))

beforeEach(() => {
  signIn(null)
  mocks.members.mockClear()
  track.mockClear()
  mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
  mocks.house.mockResolvedValue(REP)
  mocks.members.mockResolvedValue({ state: 'WA', district: '7', members: [REP] })
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { cleanup(); localStorage.clear(); window.history.replaceState(null, '', '/'); vi.restoreAllMocks() })

describe('the site, with two accounts at one computer', () => {
  const site = (path) => <HelmetProvider><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></HelmetProvider>
  // What stands in the fields. "I agree" and "I disagree" of the letter are choices, not something typed.
  const filled = () => [...document.querySelectorAll('main input:not([type="radio"])')].map((input) => input.value).join('')

  it('shows each account its own address, people and favorites on My reps', async () => {
    saveUserAddress(HOME, ANNA.id)
    toggleFavorite(REP, ANNA.id)
    signIn(ANNA)
    const { container, rerender } = render(site('/my-representative'))
    expect((await screen.findAllByRole('heading', { name: 'Pramila Jayapal' })).length).toBeGreaterThan(0)
    expect(container).toHaveTextContent('12 Elm St')

    // The same open page, after another account signs in.
    signIn(BEN)
    rerender(site('/my-representative'))
    expect(container.querySelector('main h1')).toHaveTextContent('Find Your Representatives')
    expect(container.querySelector('main')).not.toHaveTextContent(/Elm|98101|Jayapal|Favorites/)
    expect(filled()).toBe('')

    // And back: nothing of the first account is lost.
    signIn(ANNA)
    rerender(site('/my-representative'))
    expect((await screen.findAllByRole('heading', { name: 'Pramila Jayapal' })).length).toBeGreaterThan(0)
  })

  it('does not take over the place a visitor gave in a letter', () => {
    saveUserAddress(HOME)
    signIn(BEN)
    expect(render(site('/my-representative')).container).not.toHaveTextContent('Elm')
  })

  it('leaves nothing of one account in the public lookup, and saves nothing of it for the next', async () => {
    signIn(ANNA)
    const { container, rerender } = render(site('/find-my-representative#street'))
    fireEvent.change(container.querySelector('#street'), { target: { value: HOME.street } })
    fireEvent.change(container.querySelector('[name="zip"]'), { target: { value: HOME.zip } })
    fireEvent.change(container.querySelector('[name="state"]'), { target: { value: 'WA' } })
    await act(async () => fireEvent.submit(container.querySelector('main form')))
    expect(await screen.findByRole('link', { name: /Save to My/ })).toBeInTheDocument()

    signIn(null)
    rerender(site('/find-my-representative#street'))
    expect(filled()).toBe('')
    signIn(BEN)
    rerender(site('/find-my-representative#street'))
    expect(filled()).toBe('')
    expect(container.querySelector('main')).not.toHaveTextContent(/Elm|Jayapal/)
    expect(screen.queryByRole('link', { name: /Save to My/ })).toBeNull()
  })

  it('closes the account sheet of the last account', () => {
    signIn(ANNA)
    const { container, rerender } = render(site('/about'))
    fireEvent.click(container.querySelector('button.platform-avatar'))
    expect(screen.getByRole('dialog')).toHaveTextContent('anna@example.com')
    signIn(BEN)
    rerender(site('/about'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(container.querySelector('main').inert).toBeFalsy()
  })

  it('goes on with what a visitor typed when they sign in', () => {
    const { container, rerender } = render(site('/find-my-representative#street'))
    fireEvent.change(container.querySelector('#street'), { target: { value: HOME.street } })
    signIn(ANNA)
    rerender(site('/find-my-representative#street'))
    expect(container.querySelector('#street')).toHaveValue(HOME.street)
  })
})

describe('what was saved before accounts were kept apart', () => {
  const old = JSON.stringify({ address: HOME, favorites: [REP] })
  const FROM_BEFORE = { ...ANNA, last_sign_in_at: '2026-12-26T10:00:00Z' }
  const SINCE_THEN = { ...BEN, last_sign_in_at: '2026-12-28T10:00:00Z' }

  it('goes to the account that was signed in here by then', () => {
    localStorage.setItem('userData', old)
    session(FROM_BEFORE)
    giveOldDataAnOwner()
    expect(getUserAddress(ANNA.id)).toEqual(HOME)
    expect(getFavorites(ANNA.id)).toHaveLength(1)
    expect(localStorage.getItem('userData')).toBeNull()
  })

  it.each([['nobody is signed in', null], ['somebody has signed in since', SINCE_THEN], ['the session does not say since when', BEN], ['the session says nothing about when', { ...BEN, last_sign_in_at: null }]])('is put aside, and shown to nobody, when %s', (_, user) => {
    localStorage.setItem('userData', old)
    if (user) session(user)
    giveOldDataAnOwner()
    session(SINCE_THEN)
    giveOldDataAnOwner()
    expect(getUserAddress(BEN.id)).toBeNull()
    expect(getUserAddress()).toBeNull()
    expect(localStorage.getItem('userData:unclaimed')).toBe(old)
  })

  it('never replaces what an account has saved since, when an old page that is still open writes again', () => {
    const newer = { ...HOME, street: '23 Oak St' }
    session(FROM_BEFORE)
    saveUserAddress(newer, ANNA.id)
    localStorage.setItem('userData', old)
    giveOldDataAnOwner()
    expect(getUserAddress(ANNA.id)).toEqual(newer)
    expect(getFavorites(ANNA.id)).toEqual([])
    expect(localStorage.getItem('userData:unclaimed')).toBe(old)
  })

  it('waits in a browser that is full, and does not go to the next account then', () => {
    localStorage.setItem('userData', old)
    session(FROM_BEFORE)
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    giveOldDataAnOwner()
    full.mockRestore()
    expect(localStorage.getItem('userData')).toBe(old)
    session(SINCE_THEN)
    giveOldDataAnOwner()
    expect(getUserAddress(BEN.id)).toBeNull()
  })
})

describe('a letter, with two accounts at one computer', () => {
  const context = { kind: 'vote', ref: 'vote:119-house-2-295', title: 'On Passage', sourceUrl: 'https://clerk.house.gov/Votes/2026295', href: '/vote/119/house/2/295', chamber: 'house', date: '2026-09-03', result: 'Passed', memberVotes: {} }
  // As App.jsx keys every page.
  const Keyed = () => <main key={useReaderTurn()}><TellYourRep context={context} /></main>
  const Page = () => <BrowserRouter><Keyed /></BrowserRouter>
  const toggle = () => fireEvent.click(document.querySelector('.tyr-toggle'))
  const typed = () => [...document.querySelectorAll('.tyr input:not([type="radio"]), .tyr textarea')].map((el) => el.value).join('|')
  const answer = { state: 'WA', district: '7', members: [REP] }

  it.each([['closed', true], ['open', false]])('starts anew for the next account when it was %s', async (_, closed) => {
    saveUserAddress(HOME, ANNA.id)
    signIn(ANNA)
    const { rerender } = render(<Page />)
    toggle()
    fireEvent.change(await screen.findByLabelText('Your message'), { target: { value: 'I live at 12 Elm St.' } })
    if (closed) toggle()
    signIn(null)
    rerender(<Page />)
    signIn(BEN)
    rerender(<Page />)
    toggle()
    await waitFor(() => expect(screen.getByLabelText(/ZIP/)).toBeVisible())
    expect(typed()).not.toMatch(/Elm|98101/)
    expect(document.body).not.toHaveTextContent('Jayapal')
    expect(getUserAddress(BEN.id)).toBeNull()
  })

  // An answer nobody will see any more: not shown, not saved, not counted.
  it.each([['before', true], ['after', false]])('drops an answer for the last account that comes %s the next one opens the letter', async (_, early) => {
    let arrive
    mocks.members.mockReturnValueOnce(new Promise((done) => { arrive = done }))
    saveUserAddress(HOME, ANNA.id)
    signIn(ANNA)
    const { rerender } = render(<Page />)
    toggle()
    toggle()
    if (early) await act(async () => arrive(answer))
    signIn(BEN)
    rerender(<Page />)
    toggle()
    // Counting takes a moment.
    await act(async () => { if (!early) arrive(answer) })
    expect(typed()).toBe('|')
    expect(document.body).not.toHaveTextContent('Jayapal')
    expect(track).not.toHaveBeenCalled()
    expect(localStorage.getItem('bw-lookup-week')).toBeNull()
  })

  it('does not open by itself for the next account, although a link had opened it for the last one', async () => {
    window.history.replaceState(null, '', `${context.href}#tell-your-rep`)
    saveUserAddress(HOME, ANNA.id)
    saveUserAddress(HOME, BEN.id)
    signIn(ANNA)
    const { rerender } = render(<Page />)
    expect(await screen.findByLabelText('Your message')).toBeVisible()
    toggle()
    track.mockClear()
    signIn(BEN)
    rerender(<Page />)
    expect(document.querySelector('.tyr-toggle')).toHaveAttribute('aria-expanded', 'false')
    expect(track).not.toHaveBeenCalled()
    expect(window.location.hash).toBe('')
  })

  it('stays while its writer signs in, and keeps the place they gave', async () => {
    const { rerender } = render(<Page />)
    toggle()
    fireEvent.change(await screen.findByLabelText(/ZIP/), { target: { value: '98101' } })
    fireEvent.submit(document.querySelector('.tyr form'))
    fireEvent.change(await screen.findByLabelText('Your message'), { target: { value: 'My own words' } })
    signIn(ANNA)
    rerender(<Page />)
    expect(screen.getByLabelText('Your message')).toHaveValue('My own words')
  })

  describe('that took its place from what the browser saved for visitors', () => {
    const OAK = { ...HOME, street: '23 Oak St', zip: '98102' }
    const signInHere = (rerender) => { signIn(BEN); rerender(<Page />) }
    beforeEach(() => saveUserAddress(HOME))

    it('takes the place of the account that signs in, and leaves what it has saved alone', async () => {
      saveUserAddress(OAK, BEN.id)
      const { rerender } = render(<Page />)
      toggle()
      await screen.findByLabelText('Your message')
      toggle()
      signInHere(rerender)
      toggle()
      fireEvent.click(await screen.findByText('Change location'))
      expect(typed()).toMatch(/98102\|23 Oak St/)
      await act(async () => fireEvent.submit(document.querySelector('.tyr form')))
      expect(getUserAddress(BEN.id)).toMatchObject({ street: '23 Oak St', zip: '98102' })
      expect(getUserAddress()).toEqual(HOME)
    })

    it.each([['before', true], ['after', false]])('shows and counts nothing of it when the answer comes %s the sign-in', async (_, early) => {
      let arrive
      mocks.members.mockReturnValueOnce(new Promise((done) => { arrive = done }))
      const { rerender } = render(<Page />)
      toggle()
      toggle()
      if (early) await act(async () => arrive(answer))
      signInHere(rerender)
      if (!early) await act(async () => arrive(answer))
      toggle()
      await act(async () => {})
      expect(typed()).toBe('|')
      expect(document.body).not.toHaveTextContent('Jayapal')
      expect(track).not.toHaveBeenCalled()
    })

    it('goes on with what the visitor wrote', async () => {
      const { rerender } = render(<Page />)
      toggle()
      fireEvent.change(await screen.findByLabelText('Your message'), { target: { value: 'My own words' } })
      signInHere(rerender)
      expect(screen.getByLabelText('Your message')).toHaveValue('My own words')
    })

    // The name, the seat and the vote in it are the first member's.
    it('leaves a letter that was begun with the member it is for, although the account has another one', async () => {
      const pelosi = { bioguideId: 'P000197', name: 'Pelosi, Nancy', chamber: 'house', state: 'CA', district: '11', party: 'Democratic' }
      saveUserAddress({ ...OAK, state: 'CA' }, BEN.id)
      const { rerender } = render(<Page />)
      toggle()
      const letter = await screen.findByLabelText('Your message')
      const words = letter.value.replace(/\[[^\]]+\]/, 'Thank you.')
      expect(words).toMatch(/^Dear Representative Jayapal[^]*Thank you\./)
      fireEvent.change(letter, { target: { value: words } })
      toggle()
      mocks.members.mockResolvedValue({ state: 'CA', district: '11', members: [pelosi] })
      signInHere(rerender)
      await act(async () => {})
      toggle()
      expect(screen.getByLabelText('Your message')).toHaveValue(words)
      expect(screen.getByRole('radio', { checked: true })).toHaveAttribute('value', REP.bioguideId)
      fireEvent.click(screen.getByText('Change location'))
      expect(screen.getByLabelText(/ZIP/)).toHaveValue('')
      expect(screen.getByLabelText(/Street/)).toHaveValue('')
      expect(getUserAddress(BEN.id).street).toBe('23 Oak St')
    })

    // The street was still there after either, and "Find my members" saved it for the account.
    it.each([['tried again after an error', (form) => form], ['changed the ZIP only', (form) => { fireEvent.change(form.querySelector('input'), { target: { value: '98115' } }); return form }]])('gives it back also when the visitor %s', async (_, change) => {
      mocks.members.mockRejectedValueOnce(new Error('offline'))
      const { rerender } = render(<Page />)
      toggle()
      await screen.findByText(/couldn't look up your members/)
      await act(async () => fireEvent.submit(change(document.querySelector('.tyr form'))))
      expect(await screen.findByLabelText('Your message')).toBeVisible()
      signInHere(rerender)
      expect(typed()).toBe('|')
      expect(getUserAddress(BEN.id)).toBeNull()
    })
  })

  it('waits for the session before it says that nothing is saved', async () => {
    saveUserAddress(HOME, ANNA.id)
    mocks.auth = { user: null, loading: true }
    const { rerender } = render(<Page />)
    toggle()
    signIn(ANNA)
    rerender(<Page />)
    await waitFor(() => expect(mocks.members).toHaveBeenCalledWith(HOME))
  })
})
