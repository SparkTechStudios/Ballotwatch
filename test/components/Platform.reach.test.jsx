import '@testing-library/jest-dom/vitest'
// Value: protects=every feature can be reached: a signed-in reader has the platform's menu on every page and every page is
//     in it or under the profile picture, a visitor has Members and Ask your AI in the top row, and the footer lists the rest;
//   fails_when=a page has no link that leads to it, a menu entry is dropped, or signed-in readers get the website's row or footer again;
//   why_new=on October 6, 2026 a quieter landing page took every tool out of the one shared navigation, and a test here kept
//     it that way until the founder found his own members list missing on December 27; seam=AuthContext, AccessGate
// Founder, December 27, 2026: "Where are the members of Congress? Why can't I see that page? Why is it only in the footer?
// Why are we not emphasizing the MCP features?" and "Make sure this doesn't happen again."
// The same day, about a signed-in reader on every platform: "I shouldn't see the nav anymore ... It's supposed to be a separate
// portal", and "lets apply them to BallotWatch as well". So the footer is the website's only, and what it had for a signed-in
// reader moved under the profile picture (PLATFORM_ABOUT), entry by entry.
// Never take an entry out of these lists to make a change pass. A feature leaves the menu in the founder's own words only.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, matchPath } from 'react-router-dom'

const auth = vi.hoisted(() => ({ user: null, loading: false }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ ...auth, signOut: vi.fn() }) }))
vi.mock('@vercel/analytics/react', () => ({ Analytics: () => null }))
// Only what stands around a page: the pages themselves would load the whole record.
vi.mock('../../src/components/AccessGate', () => ({ default: () => null }))
vi.mock('../../src/components/ShutdownBanner', () => ({ default: () => null }))
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: vi.fn() } }))

import App from '../../src/App'
import { NAV_LINKS } from '../../src/components/Navigation'
import { PLATFORM_ABOUT, PLATFORM_LINKS, PLATFORM_MAIN, isHere } from '../../src/config/platform'
import { GUEST_LOOKUP_PATH, isGatedPath } from '../../src/config/access'
import { SHOW_BILL_ALERTS, SHOW_BRIEFINGS } from '../../src/config/features'
import { chrome } from '../../api/_lib/renderPage.js'
import { ABOUT, EVERY_PAGE, IN_THE_FOOTER, LABELS, RECORDS, TABS, TITLES } from '../helpers/platformTitles'

const source = (file) => readFileSync(resolve(process.cwd(), file), 'utf8')

// Every page the app knows, also the ones behind a switch, read from the routes themselves.
const ROUTES = [...source('src/App.jsx').matchAll(/<Route\s+path=(?:"([^"]+)"|\{(\w+)\})/g)].map(([, path, name]) => path ?? { GUEST_LOOKUP_PATH }[name])
const PAGES = ROUTES.filter((path) => path !== '*' && !path.includes(':'))
// Switched off in src/config/features.js. With the switch on, these need a way in like every other page.
const SWITCHED = ['/alerts', '/briefings', '/pricing']
const OFF = [!SHOW_BILL_ALERTS && '/alerts', !SHOW_BRIEFINGS && '/briefings', !SHOW_BRIEFINGS && '/pricing']

// Neither in the menu nor in the footer. The two pages of the API account are under the profile picture as well.
const ON_ANOTHER_PAGE = {
  '/developers/keys': ['DeveloperPortal', "'/developers/keys'"],
  '/developers/usage': ['ApiKeyManager', "'/developers/usage'"],
  [GUEST_LOOKUP_PATH]: ['MyPolitician', 'to={lookupHref(search)}'], // the lookup by ZIP code, for any place
  '/chamber/house': ['ChamberPage', '/house`'], // the Senate and House switch
  '/chamber/methodology': ['ChamberPage', 'to="/chamber/methodology"'],
}
const NOT_THE_PLATFORM = {
  '/': 'the landing page, which never shows signed-in state',
  '/auth': 'sign-in', '/auth/callback': 'sign-in', '/auth/reset': 'sign-in',
  '/members': 'the same list as /all, for a visitor',
}

const open = (path) => render(<HelmetProvider><MemoryRouter initialEntries={[path]}><App /></MemoryRouter></HelmetProvider>)
const hrefs = (root, selector) => [...root.querySelectorAll(selector)].map((a) => a.getAttribute('href'))
const signIn = () => { auth.user = { id: 'u1', email: 'reader@example.com' } }

afterEach(() => { cleanup(); auth.user = null; auth.loading = false; localStorage.clear() })

describe('the platform has a way to every feature', () => {
  // Every page is named in this file or among the menu's titles, so one that goes missing is noticed as well as a new one.
  it('knows every page of the app, and none of them is gone', () => {
    const named = [...Object.keys(TITLES), ...IN_THE_FOOTER, ...Object.keys(ON_ANOTHER_PAGE), ...Object.keys(NOT_THE_PLATFORM), ...SWITCHED, ...Object.keys(RECORDS), '*']
    expect([...ROUTES].sort()).toEqual(named.sort())
    // The browser goes to one address of each kind (test/e2e/platform.spec.ts).
    expect(Object.values(RECORDS).filter((path) => !EVERY_PAGE[path] && !path.startsWith('/committee/'))).toEqual([])
  })

  it.each(PAGES)('%s is in the menu, or has its own way in', (path) => {
    if (NOT_THE_PLATFORM[path] || OFF.includes(path)) return
    if (PLATFORM_LINKS.some((link) => link.to === path)) return
    // Behind the account wall nobody finds a page that the menu does not name.
    expect([path, isGatedPath(path)]).toEqual([path, false])
    if (!ON_ANOTHER_PAGE[path]) { expect(PLATFORM_ABOUT.map((link) => link.to)).toContain(path); return }
    const [page, link] = ON_ANOTHER_PAGE[path]
    expect(source(`src/components/${page}.jsx`)).toContain(link)
  })

  it('names the tools the founder missed', () => {
    expect(Object.fromEntries(PLATFORM_LINKS.map((link) => [link.to, link.label]))).toEqual(LABELS)
    expect(Object.fromEntries(PLATFORM_MAIN.map((link) => [link.to, link.tab || link.label]))).toEqual(TABS)
    // Five at most: they are the tabs of a phone.
    expect(PLATFORM_MAIN.map((link) => link.to)).toEqual(['/my-representative', '/all', '/bills', '/this-week', '/ask-your-ai'])
  })
})

describe('what a signed-in reader sees', () => {
  it.each([...PAGES.filter((path) => !['/', '/auth', '/auth/callback', '/auth/reset'].includes(path)), ...Object.values(RECORDS)])('%s stands in the platform', (path) => {
    signIn()
    const { container } = open(path)
    expect(container.querySelector('.app')).toHaveClass('is-platform')
    expect(container.querySelector('.bw-masthead')).toBeNull()
    expect(container.querySelector('footer.footer')).toBeNull()
    expect(hrefs(container, '#platform-menu nav a')).toEqual(PLATFORM_LINKS.map((link) => link.to))
    expect(hrefs(container, '.platform-tabs a')).toEqual(PLATFORM_MAIN.map((link) => link.to))
    expect(within(container.querySelector('.platform-nav')).getByRole('button', { name: 'Your account' })).toHaveTextContent('R')
  })

  it.each(['/auth', '/Auth/', '/auth/reset', '/%61uth/reset', '/auth/callback'])('%s stays the website, without signed-in state', (path) => {
    signIn()
    const { container } = open(path)
    expect(container.querySelector('.platform-nav')).toBeNull()
    expect(container.textContent).not.toMatch(/Account|Sign out|reader@example\.com/)
    expect(hrefs(container, 'footer.footer a')).toContain('/auth')
    expect(hrefs(container, 'nav.topnav > a')).toEqual(NAV_LINKS.map((link) => link.to))
  })

  it('has the menu from the first moment, while a stored session is still being read', () => {
    auth.loading = true
    localStorage.setItem('sb-abc-auth-token', JSON.stringify({ user: { id: 'u1', email: 'reader@example.com' } }))
    const { container } = open('/all')
    expect(container.querySelector('.platform-nav')).not.toBeNull()
    // The session may be over, so nobody is named yet.
    expect(container.textContent).not.toMatch(/Account|reader@example\.com/)
    cleanup()
    // Something left under that name is no session.
    for (const left of ['{}', 'null', 'x', null]) {
      localStorage.clear()
      if (left) localStorage.setItem('sb-abc-auth-token', left)
      expect(open('/all').container.querySelector('.platform-nav')).toBeNull()
      cleanup()
    }
  })

  it.each([['/politician/P000197', '/all'], ['/bill/119/hr/1', '/bills'], ['/vote/119/house/2/1', '/this-week'], ['/find-my-representative', '/my-representative'], ['/blog/a-story', '/blog'], ['/methodology/corrections', '/how-it-works']])(
    '%s marks its entry in the menu', (path, entry) => {
      expect(PLATFORM_LINKS.filter((link) => isHere(link, path)).map((link) => link.to)).toEqual([entry])
      signIn()
      expect(hrefs(open(path).container, '#platform-menu [aria-current="true"]')).toEqual([entry])
    })

  it.each(['/all', '/ALL/', '/%61ll'])('%s is the page itself', (path) => {
    signIn()
    expect(hrefs(open(path).container, '#platform-menu [aria-current="page"]')).toEqual(['/all'])
  })
})

describe('what a visitor sees', () => {
  it('has the members and the way to ask an assistant in the top row, on every page', () => {
    for (const path of ['/', '/this-week', '/politician/P000197']) {
      const { container } = open(path)
      expect(container.querySelector('.platform-nav')).toBeNull()
      expect([...container.querySelectorAll('nav.topnav > a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
        ['Members', '/members'], ['How it works', '/how-it-works'], ['The government', '/government'], ['Ask your AI', '/ask-your-ai'], ['For developers', '/developers'],
      ])
      cleanup()
    }
  })

  it('gets the same row from the server', () => {
    const row = chrome('').match(/<nav class="topnav">([\s\S]*?)<\/nav>/)[1]
    expect([...row.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(([, to, label]) => ({ to, label }))).toEqual(NAV_LINKS)
  })
})

describe('every page of the site is listed', () => {
  const missing = (links) => PAGES.filter((path) => !NOT_THE_PLATFORM[path] && !OFF.includes(path) && !ON_ANOTHER_PAGE[path] && !links.includes(path))
  const account = (container) => { fireEvent.click(within(container).getByRole('button', { name: 'Your account' })); return container.querySelector('[role="dialog"]') }

  it('for a visitor in the footer', () => {
    const links = hrefs(open('/about').container, 'footer.footer a')
    expect(missing([...links, '/all'])).toEqual([])
    expect(links).toContain('/members')
  })

  it('for a signed-in reader in the menu and under the profile picture', () => {
    signIn()
    const { container } = open('/about')
    const panel = account(container)
    expect(missing([...hrefs(container, '#platform-menu nav a'), ...hrefs(panel, 'a')])).toEqual([])
    // What the footer had for them until December 27, 2026, with its words. The rest of it was in the menu already.
    expect(Object.fromEntries([...panel.querySelectorAll('.account-about a')].map((a) => [a.getAttribute('href'), a.textContent]))).toEqual(ABOUT)
    expect(panel).toHaveTextContent(`© ${new Date().getFullYear()} SparkTech Studios`)
    expect(panel).toHaveTextContent(/not affiliated with the U\.S\. Congress/)
    expect(container.querySelector('#platform-menu .platform-studio')).toHaveTextContent('SparkTech Studios')
  })
})

describe('every link leads to a page', () => {
  it.each([[false], [true]])('in the menu, the account, the top row and the footer (signed in: %s)', (signedIn) => {
    if (signedIn) signIn()
    const { container } = open('/about')
    fireEvent.click(container.querySelector(signedIn ? 'button.platform-avatar' : '.nav-burger'))
    const inside = hrefs(container, 'a').filter((href) => href.startsWith('/') && !/\.txt$/.test(href)).map((href) => href.split(/[?#]/)[0])
    expect(inside.length).toBeGreaterThan(25)
    expect(inside.filter((href) => !ROUTES.some((route) => route !== '*' && matchPath(route, href)))).toEqual([])
  })
})
