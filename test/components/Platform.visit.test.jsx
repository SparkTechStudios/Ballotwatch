// Value: protects=whoever is signed in gets to every tool: the real app, with its routes, account wall and pages, opened at a
//     phone's, a tablet's and a laptop's width and clicked through by what is on the screen;
//   fails_when=a route is gone or behind a switch, a page does not open, or the menu, its button or the tabs are not there to click;
//   why_new=Platform.reach.test.jsx reads the lists, and stayed green with the map's route switched off and with the menu button
//     opening the account sheet (review of December 27, 2026); seam=AuthContext, database client, fetch
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { BEHIND, RECORDS, TITLES } from '../helpers/platformTitles'
import { dressFor, onScreen } from '../helpers/window'

const auth = vi.hoisted(() => ({ user: null, loading: false }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ ...auth, signOut: vi.fn() }) }))
vi.mock('@vercel/analytics/react', () => ({ Analytics: () => null }))
// Every question to the database gets an empty answer.
vi.mock('../../src/lib/supabase', () => {
  const query = new Proxy(() => {}, { get: (_, name) => (name === 'then' ? (done) => done({ data: [], error: null, count: 0 }) : () => query), apply: () => query })
  return { supabase: query }
})
vi.mock('../../src/services/congress', async (original) => ({
  ...await original(),
  getAllCurrentMembers: async (batch) => {
    const all = [{ bioguideId: 'P000197', name: 'Pelosi, Nancy', chamber: 'house', state: 'CA', district: '11', party: 'Democratic' }]
    batch?.(all, true)
    return all
  },
}))

import App from '../../src/App'
import { PLATFORM_LINKS, PLATFORM_MAIN } from '../../src/config/platform'
import { isGatedPath } from '../../src/config/access'
import articles from '../../src/data/articles'

let undress = () => {}
const Where = () => { const { pathname, search, hash } = useLocation(); return <><output data-testid="where">{pathname}</output><output data-testid="rest">{search + hash}</output></> }
const site = (path) => <HelmetProvider><MemoryRouter initialEntries={[path]}><App /><Where /></MemoryRouter></HelmetProvider>
const open = (path) => render(site(path))
const where = () => document.querySelector('[data-testid="where"]').textContent
const title = () => document.querySelector('main h1')?.textContent
const inMain = (selector) => [...document.querySelectorAll(selector)].filter(onScreen)

// Where the click led, and what stood there.
async function follow(link, to) {
  if (!link) return 'nothing to click'
  await act(async () => { fireEvent.click(link) })
  await waitFor(() => expect(title()).toBe(TITLES[to]), { timeout: 3000 }).catch(() => {})
  return `${where()}: ${title()}`
}

beforeEach(() => {
  window.scrollTo = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{"type":"FeatureCollection","features":[]}', { headers: { 'content-type': 'application/json' } })))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  auth.user = { id: 'u1', email: 'reader@example.com' }
})
afterEach(() => { vi.useRealTimers(); cleanup(); undress(); auth.user = null; localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const EVERY_PAGE = Object.fromEntries(PLATFORM_LINKS.map(({ to }) => [to, `${to}: ${TITLES[to]}`]))

describe('a signed-in reader clicks through the platform', () => {
  it('has a title to look for on every page of the menu', () => expect(Object.keys(TITLES)).toEqual(PLATFORM_LINKS.map(({ to }) => to)))

  it.each([['a phone', 390], ['a tablet', 820], ['a small laptop', 1099], ['a laptop', 1100], ['a wide window', 1440]])('gets to every entry of the menu on %s (%i px)', async (_, width) => {
    undress = dressFor(width)
    open('/about')
    const led = {}
    for (const { to } of PLATFORM_LINKS) {
      const [button] = inMain('.platform-nav button').filter((el) => el.getAttribute('aria-label') === 'Open menu')
      expect(Boolean(button)).toBe(width < 1100)
      if (button) fireEvent.click(button)
      const selector = `#platform-menu a[href="${to}"]`
      const toggle = document.querySelector(selector)?.closest('.platform-group')?.querySelector('button')
      if (width >= 1100 && toggle?.getAttribute('aria-expanded') === 'false') {
        expect(onScreen(toggle)).toBe(true)
        fireEvent.click(toggle)
      }
      led[to] = await follow(inMain(selector)[0], to)
    }
    expect(led).toEqual(EVERY_PAGE)
  })

  it.each([['the tabs of a phone', 390, 900], ['the rail of a tablet', 820, 900], ['the tabs of a phone on its side', 844, 390]])('has the five main pages one tap away: %s', async (_, width, height) => {
    undress = dressFor(width, height)
    open('/about')
    const led = {}
    for (const { to } of PLATFORM_MAIN) led[to] = await follow(inMain(`nav[aria-label="Main pages"] a[href="${to}"]`)[0], to)
    expect(led).toEqual(Object.fromEntries(PLATFORM_MAIN.map(({ to }) => [to, EVERY_PAGE[to]])))
    // The open menu says the same: a phone's tabs make room for it, a tablet's rail stands beside it.
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(inMain('.platform-tabs a')).toHaveLength(height > 500 && width > 760 ? 5 : 0)
  })

  it.each([[390], [820], [1440]])('opens the account from the profile picture and gets back out (%i px)', (width) => {
    undress = dressFor(width)
    const { getByRole } = open('/about')
    const [account] = inMain('button.platform-avatar')
    account.focus()
    fireEvent.click(account)
    expect(within(getByRole('dialog')).getByText('reader@example.com')).toBeInTheDocument()
    // Nothing behind the sheet can be reached, and the focus comes back to something on the screen.
    expect(inMain('a, button, input').every((el) => getByRole('dialog').contains(el))).toBe(true)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(inMain('main a').length).toBeGreaterThan(0)
    expect(document.activeElement).toBe(account)
  })
})

// The founder, December 27, 2026: "It's supposed to be a separate portal for the user to actually sign in. I shouldn't see the nav anymore".
describe('the website is for people who are not signed in', () => {
  const website = () => document.querySelector('.bw-masthead, footer.footer, .landing')
  it.each([['/', '/my-representative'], ['/?utm_source=newsletter&utm_campaign=jan#top', '/my-representative?utm_source=newsletter&utm_campaign=jan#top'], ['/nowhere', '/my-representative'], ['/?joinPilot=2026-12-21', '/find-my-representative?joinPilot=2026-12-21']])('%s leads to the platform', async (from, to) => {
    // An invitation to the lookup study, in the week it is for.
    if (from.includes('joinPilot')) vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00Z'), toFake: ['Date'] })
    open(from)
    await waitFor(() => expect(title()).toBe('Find Your Representatives'))
    if (from.includes('joinPilot')) expect(screen.getByRole('button', { name: 'Join the lookup study' })).toBeInTheDocument()
    expect(where() + document.querySelector('[data-testid="rest"]').textContent).toBe(to)
    expect(website()).toBeNull()
  })

  it('the landing page waits for a stored session, and comes when that is over', () => {
    auth.user = null
    auth.loading = true
    localStorage.setItem('sb-abc-auth-token', JSON.stringify({ user: { id: 'u1' } }))
    const { rerender } = open('/')
    expect([where(), website(), document.querySelector('.gate-loading') !== null]).toEqual(['/', null, true])
    auth.loading = false
    localStorage.clear()
    rerender(site('/'))
    expect([where(), document.querySelector('.landing') !== null, document.querySelector('.platform-nav')]).toEqual(['/', true, null])
  })

  it('signing out leads to the landing page, also while the session is still ending', async () => {
    open('/bills')
    fireEvent.click(screen.getByRole('button', { name: 'Your account' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Sign out' })) })
    expect([where(), document.querySelector('.landing') !== null, document.querySelector('.platform-nav')]).toEqual(['/', true, null])
    expect(document.body.textContent).not.toMatch(/reader@example\.com/)
    // Signed in again, and back to that page: on to the platform.
    auth.user = { ...auth.user, last_sign_in_at: '2026-12-27T13:00:00Z' }
    await act(async () => { fireEvent.click(document.querySelector('.bw-masthead .brand')) })
    await waitFor(() => expect(where()).toBe('/my-representative'))
  })
})

// Signing in ends nothing (src/utils/useReaderTurn.js), also when it happens in another tab and takes the landing page away.
describe('a letter that a visitor is writing', () => {
  const message = () => screen.getByRole('textbox', { name: 'Your message' })
  const senator = () => screen.getByRole('combobox', { name: 'Senator' })
  const visitor = async () => {
    auth.user = null
    const { rerender } = open('/')
    fireEvent.change(senator(), { target: { value: 'C000127' } })
    fireEvent.click(screen.getByLabelText('I disagree'))
    fireEvent.change(message(), { target: { value: 'My edited letter' } })
    return async (user) => { auth.user = user; await act(async () => { rerender(site('/')) }) }
  }

  it('goes on under My reps when they sign in, with its senator and their view', async () => {
    const become = await visitor()
    await become({ id: 'u1', email: 'reader@example.com' })
    await waitFor(() => expect(where()).toBe('/my-representative'))
    expect(message()).toHaveValue('My edited letter')
    expect(senator()).toHaveValue('C000127')
    expect(screen.getByLabelText('I disagree')).toBeChecked()
  })

  it('is not there for the next account, and what an account writes is not there for a visitor', async () => {
    const become = await visitor()
    await become({ id: 'u1', email: 'reader@example.com' })
    fireEvent.change(message(), { target: { value: 'Written by the first account' } })
    await become({ id: 'u2', email: 'other@example.com' })
    expect(message().value).toMatch(/^Dear Senator/)
    await become(null)
    cleanup()
    open('/')
    expect(message().value).toMatch(/^Dear Senator/)
  })
})

// Pages that only another page links to: from an entry of the menu, by what is pressed there.
describe('the pages behind a page', () => {
  it.each(BEHIND)('opens from %s: %j', async (start, steps) => {
    undress = dressFor(1440)
    open(start)
    for (const [name, to, heading] of steps) {
      const pressed = () => [...document.querySelectorAll('main a, main button')].find((el) => name.test(el.textContent.trim()))
      await waitFor(() => expect(pressed()).toBeTruthy())
      const link = pressed()
      expect(onScreen(link)).toBe(true)
      await act(async () => { fireEvent.click(link) })
      // A plain link loads the page anew.
      if (link.matches('a') && where() === start && start !== to) { cleanup(); open(link.getAttribute('href')) }
      await waitFor(() => expect([where(), title()]).toEqual([to, heading]))
    }
  })
})

// An address that has no page any more leads to the landing page.
describe('the page of one record', () => {
  // Committees have a switch of their own in App.jsx.
  const OFF = import.meta.env.VITE_BILLS_SHOW_ROUTING_PANEL !== 'true' && '/committee/HSAP'
  it.each(Object.values(RECORDS).filter((path) => path !== OFF))('%s is there', async (path) => {
    open(path)
    await waitFor(() => expect(document.querySelector('main').textContent).toBeTruthy())
    expect(where()).toBe(path)
  })

  it('every article has its link on the blog', () => {
    open('/blog')
    expect([...document.querySelectorAll('main a[href^="/blog/"]')].map((a) => a.getAttribute('href')).sort()).toEqual(articles.map(({ slug }) => `/blog/${slug}`).sort())
  })

  // The ones that are written in the code, so nothing has to answer for them here.
  it.each([['/blog/how-a-bill-becomes-law-2026', 'How a Bill Becomes Law in 2026'], ['/incoming-congress/barry-moore', 'Barry Moore'], ['/methodology/corrections', 'Corrections']])('%s is its own page', (path, heading) => {
    open(path)
    expect(title()).toMatch(new RegExp(heading, 'i'))
  })
})

describe('somebody in the lookup study', () => {
  // The band is where a lookup from a public page starts, and its click is the study's first event.
  it('keeps the closing band and its link on the platform; everybody else has My reps in the menu', async () => {
    open('/about?from=pilot-update')
    expect(document.querySelector('.closing-cta')).toBeNull()
    cleanup()
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-12T17:00:00Z') })
    localStorage.setItem('bw-representative-pilot-v1', JSON.stringify({ date: '2027-01-11', weeks: {} }))
    open('/about?from=pilot-update')
    expect(document.querySelector('.platform-nav')).not.toBeNull()
    const link = document.querySelector('.closing-cta a')
    expect(link).toHaveAttribute('href', '/find-my-representative?from=pilot-update')
    await act(async () => { fireEvent.click(link) })
    vi.useRealTimers()
    expect(where()).toBe('/find-my-representative')
    expect(JSON.parse(localStorage.getItem('bw-representative-pilot-v1')).weeks).toMatchObject({ 1: { started: true } })
  })
})

describe('every link that stands around a page opens its page', () => {
  it.each([['of the footer, for a visitor', null, '.footer-cols a', 20], ['under the profile picture, for a signed-in reader', { id: 'u1' }, '.account-sheet a', 12]])('%s', async (_, user, where_, some) => {
    auth.user = user
    undress = dressFor(1440)
    open('/about')
    const show = () => { if (user) fireEvent.click(screen.getByRole('button', { name: 'Your account' })) }
    show()
    const links = [...new Set(inMain(where_).map((a) => a.getAttribute('href')))].filter((href) => /^\/[\w/-]*$/.test(href))
    expect(links.length).toBeGreaterThanOrEqual(some)
    for (const to of links) {
      if (!document.querySelector(where_)) show()
      await act(async () => { fireEvent.click(document.querySelector(`${where_}[href="${to}"]`)) })
      await waitFor(() => expect(title()).toBeTruthy())
      expect([to, where()]).toEqual([to, !user && isGatedPath(to) ? '/auth' : to])
      // The panel is gone with the click.
      expect(document.querySelector('[role="dialog"]')).toBeNull()
    }
  })
})
