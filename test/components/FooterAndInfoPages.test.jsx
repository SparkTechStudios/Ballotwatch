import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@vercel/analytics/react', () => ({ Analytics: () => null }))
const auth = vi.hoisted(() => ({ user: null }))
vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => ({ user: auth.user, profile: null, loading: false, isSubscribed: false }),
}))

import App from '../../src/App'
import HowItWorksPage from '../../src/components/HowItWorksPage'
import AboutPage from '../../src/components/AboutPage'
import ContactPage from '../../src/components/ContactPage'
import PrivacyPage from '../../src/components/PrivacyPage'
import TermsPage from '../../src/components/TermsPage'
import DataSourcesPage from '../../src/components/DataSourcesPage'
import MethodologyPage from '../../src/components/MethodologyPage'
import { DATA_SOURCES } from '../../src/data/infoPages'
import { METHODOLOGY_PAGES } from '../../src/data/openSource'
import { BRAND } from '../../src/config/brand'

afterEach(() => { cleanup(); auth.user = null })

function renderAt(path, ui = <App />) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </HelmetProvider>
  )
}

describe('site-wide footer', () => {
  it('renders once on a non-landing route with the expected links', () => {
    const { container } = renderAt('/about')
    const footers = container.querySelectorAll('footer.footer')
    expect(footers).toHaveLength(1)
    const hrefs = [...footers[0].querySelectorAll('a')].map((a) => a.getAttribute('href'))
    for (const href of [
      '/my-representative', '/bills', '/this-week',
      '/how-it-works', '/data-sources', '/methodology', '/methodology/ai-explanations', '/methodology/corrections',
      '/developers', '/developers/docs', '/open', '/llms.txt', '/developers#mcp',
      '/about', '/contact', '/privacy', '/terms',
      'https://github.com/Shoberman2/politalapp',
    ]) {
      expect(hrefs).toContain(href)
    }
    expect(footers[0].textContent).toMatch(/Not affiliated with the U\.S\. Congress/)
    expect(footers[0].textContent).toContain('© ' + new Date().getFullYear() + ' SparkTech Studios')
    expect(footers[0].textContent).not.toMatch(/By SparkTech Studios|Source data terms vary|Code MIT licensed/)
    expect(footers[0].textContent).not.toMatch(/From the Desk/i)

    const explore = [...footers[0].querySelectorAll('.footer-col')][0]
    const exploreLinks = [...explore.querySelectorAll('a')]
    expect(exploreLinks.at(-1).textContent).toBe('Sign in')
    expect(exploreLinks.at(-1).getAttribute('href')).toBe('/auth')
  })

  it('asks nobody to sign in who has, except on the landing page, which shows no signed-in state', () => {
    auth.user = { id: 'u1' }
    const signIn = (path) => {
      const { container, unmount } = renderAt(path)
      const found = [...container.querySelectorAll('footer.footer a')].filter((a) => a.textContent === 'Sign in').length
      unmount()
      return found
    }
    expect([signIn('/about'), signIn('/')]).toEqual([0, 1])
  })

  // Extended by /ship test coverage audit (2026-11-17).
  // Value: protects=the footer carries no primary button (the closing band
  //   above it holds the one action); its Capitol mark is the
  //   link home;
  //   fails_when=a "Find my reps" button returns to the footer, or the brand
  //   stops linking home or loses its accessible name;
  //   why_new=the footer test above checks the link columns only;
  //   seam=none;
  //   no_claim=how the footer looks (jsdom applies no stylesheet)
  it('has no button of its own, and its mark and name link home', () => {
    const { container } = renderAt('/about')
    const footer = container.querySelector('footer.footer')
    expect(footer.querySelector('.btn-primary, button')).toBeNull()
    expect([...footer.querySelectorAll('a')].filter((a) => /Find my reps/i.test(a.textContent))).toHaveLength(0)

    const home = footer.querySelector(`a[aria-label="${BRAND.name} home"]`)
    expect(home.getAttribute('href')).toBe('/')
    expect(home.querySelector('img').getAttribute('src')).toBe('/capitol-logo.svg')
    // The mark stands alone beside the small print; its name is the label.
    expect(home.textContent).toBe('')
  })
})

describe('information pages', () => {
  const pages = [
    ['/how-it-works', HowItWorksPage, /How BallotWatch Works/],
    ['/data-sources', DataSourcesPage, /How We Get Our Data/],
    ['/methodology', MethodologyPage, /How Each Number Is Made/],
    ['/methodology/corrections', MethodologyPage, /Corrections/],
    ['/about', AboutPage, /Nonpartisan Record Of Congress/],
    ['/contact', ContactPage, /How To Reach Us/],
    ['/privacy', PrivacyPage, /Privacy Notice/],
    ['/terms', TermsPage, /Terms Of Use/],
  ]

  // Methodology reads its slug from the route, so render it through Routes.
  function renderPage(path, Page) {
    return renderAt(path, (
      <Routes>
        <Route path="/methodology/:slug" element={<Page />} />
        <Route path="*" element={<Page />} />
      </Routes>
    ))
  }

  for (const [path, Page, heading] of pages) {
    it(`${path} uses the shared info-page layout, one .ip-title H1, and never says "Plainfloor"`, () => {
      const { container } = renderPage(path, Page)
      expect(container.querySelector('.info-page')).not.toBeNull()
      const h1s = container.querySelectorAll('h1')
      expect(h1s).toHaveLength(1)
      expect(h1s[0].classList.contains('ip-title')).toBe(true)
      expect(h1s[0].textContent).toMatch(heading)
      expect(container.textContent).not.toMatch(/plainfloor/i)
    })
  }

  it('has no offices page and no mention of the office channel (2026-11-17)', () => {
    const { container } = renderAt('/about', <AboutPage />)
    expect(container.querySelector('a[href="/offices"]')).toBeNull()
    expect(container.textContent).not.toMatch(/congressional offices/i)
  })

  it('info-page headings carry no italic em accents', () => {
    const mine = ['/how-it-works', '/data-sources', '/methodology', '/methodology/corrections']
    for (const [path, Page] of pages.filter(([p]) => mine.includes(p))) {
      const { container } = renderPage(path, Page)
      expect(container.querySelector('h1 em, h2 em, h3 em')).toBeNull()
      cleanup()
    }
  })

  it('follows a real bill through the article and links to its original text and vote', () => {
    const { container } = renderAt('/how-it-works', <HowItWorksPage />)
    const article = container.querySelector('article')
    expect(article.textContent).toContain('striking paragraph (5)')
    expect(article.querySelector('.bill-figure img').getAttribute('alt')).toContain('Social Security')
    expect(article.querySelector('.bill-figure').href).toContain('BILLS-118hr82enr.pdf')
    expect(article.querySelector('a[href="https://clerk.house.gov/Votes/2024456"]')).toBeTruthy()
    expect(article.querySelector('.bill-switch,.bill-track')).toBeNull()
    expect(container.querySelector('a[href="/data-sources"]')).not.toBeNull()
    expect(container.querySelector('a[href="/offices"]')).toBeNull()
  })

  it('data sources lists every source with a cadence and an external link', () => {
    const { container } = renderAt('/data-sources', <DataSourcesPage />)
    const rows = container.querySelectorAll('.ip-sources > li')
    expect(rows).toHaveLength(DATA_SOURCES.length)
    const text = container.textContent
    for (const name of ['Congress.gov API', 'Office of the Clerk', 'U.S. Senate', 'docs.house.gov', 'Census Bureau', 'Federal Election Commission']) {
      expect(text).toContain(name)
    }
    for (const row of rows) {
      expect(row.querySelector('.ip-cadence').textContent).toMatch(/^(Daily|Live|On request)$/)
      expect(row.querySelector('a[href^="https://"]')).not.toBeNull()
    }
    expect(text).toMatch(/What We Compute/)
    expect(text).toMatch(/What AI Does Here/)
    expect(container.querySelector('a[href="/methodology/corrections"]')).not.toBeNull()
  })

  it('the /data-sources route is registered in the app', () => {
    const { container } = renderAt('/data-sources')
    expect(container.querySelector('h1.ip-title').textContent).toMatch(/How We Get Our Data/)
  })

  it('methodology index lists every topic and topic pages link back', () => {
    const index = renderPage('/methodology', MethodologyPage)
    const links = [...index.container.querySelectorAll('.ip-index a')].map((a) => a.getAttribute('href'))
    expect(links).toEqual(METHODOLOGY_PAGES.map((p) => `/methodology/${p.slug}`))
    cleanup()
    const topic = renderPage('/methodology/ai-explanations', MethodologyPage)
    const back = [...topic.container.querySelectorAll('a[href="/methodology"]')]
    expect(back.some((a) => /Back to methodology/.test(a.textContent))).toBe(true)
  })

  it('llms.txt lists the data sources page', () => {
    expect(readFileSync(resolve(process.cwd(), 'public/llms.txt'), 'utf8')).toContain('https://www.ballotwatch.io/data-sources')
  })

  it('privacy notice says Tell your rep text is not sent or stored', () => {
    const { container } = renderAt('/privacy', <PrivacyPage />)
    expect(container.textContent).toMatch(/Tell your rep messages are never sent to or stored by us/)
    expect(container.textContent).toMatch(/Last updated: December 26, 2026/)
  })

  it('privacy notice is accurate about accounts and the ZIP lookup', () => {
    const { container } = renderAt('/privacy', <PrivacyPage />)
    const text = container.textContent
    expect(text).not.toMatch(/whole congressional record on .* without an account/)
    expect(text).not.toMatch(/only needed for an API key/)
    expect(text).toMatch(/hash of your password/)
    expect(text).toMatch(/ZIP code, your browser sends it to the free Zippopotam\.us service/)
    expect(text).toMatch(/street address, your browser sends it to the U\.S\. Census Bureau/)
  })

  it('contact page falls back to GitHub issues while no email is set', () => {
    const { container } = renderAt('/contact', <ContactPage />)
    if (!BRAND.contactEmail) {
      expect(container.querySelector('a[href^="mailto:"]')).toBeNull()
      expect(container.querySelector('a[href$="/issues"]')).not.toBeNull()
    }
  })

  it('about page carries the mission line', () => {
    const { container } = renderAt('/about', <AboutPage />)
    expect(container.textContent).toContain(BRAND.mission)
  })
})

// The privacy notice must name every custom analytics event and every
// localStorage key the app writes. The hardcoded lists are the reviewed
// truth; the source scan fails when code adds one the notice doesn't mention.
const TRACKED_EVENTS = [
  'real_visit', 'lookup_first', 'lookup_returned', 'lookup_again', 'lookup_no_match', 'lookup_error',
  'signup_opened', 'signed_up', 'signed_in', 'bill_shared',
  'draft_opened', 'contact_page_opened', 'message_sent_confirmed', 'record_shared',
  'rep_pilot_start', 'rep_pilot_record_clicked', 'rep_pilot_result',
]
const SESSION_KEYS = ['shutdownBannerDismissed', 'bw-pending-zip', 'bw-recovery']
const STORAGE_KEYS = ['userData', 'bw-lookup-week', 'bw-first-lookup-week', 'bw-counted-account', 'bw-agreed-terms', 'bw-pending-address', 'wrote:v1', 'bw-theme', 'chamber_scrubber_taught_v1', 'fec_', 'vpa_', 'vpa_index', 'nb_editorial_', 'bw-representative-pilot-v1']

function sourceFiles(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full))
    else if (/\.(jsx?|tsx?)$/.test(name)) out.push(full)
  }
  return out
}

describe('privacy notice matches what the code does', () => {
  const srcRoot = resolve(process.cwd(), 'src')
  const sources = sourceFiles(srcRoot).map((f) => [f, readFileSync(f, 'utf8')])

  it('names every tracked event in the analytics section', () => {
    const { getByTestId } = renderAt('/privacy', <PrivacyPage />)
    const analytics = getByTestId('analytics-events').textContent
    for (const name of TRACKED_EVENTS) expect(analytics).toContain(name)
    expect(analytics).toMatch(/lookup_returned also carries how many weeks ago/)
    expect(analytics).toMatch(/the kind of page you made it on, never with which bill, vote or member/)
  })

  it('every event name sent from src/ is in the reviewed list (and so on the page)', () => {
    const found = new Set()
    for (const [, text] of sources) {
      // Direct calls and the feature-specific telemetry wrappers.
      for (const m of text.matchAll(/\b(?:track|measure|countEvent|countShare|sendLookupPilotEvent)\(\s*['"]([a-z0-9_]+)['"]/g)) found.add(m[1])
    }
    expect(found.size).toBeGreaterThan(0)
    for (const name of found) expect(TRACKED_EVENTS).toContain(name)
    // Any track( call whose name is not a string literal must be a known wrapper.
    for (const [file, text] of sources) {
      for (const m of text.matchAll(/\btrack\(\s*([^'"\s)][^,)]*)/g)) {
        expect([file.endsWith('TellYourRep.jsx') && m[1] === 'name', file.endsWith('MemberRecord.jsx'), file.endsWith('measure.js') && m[1] === 'name']).toContain(true)
      }
      for (const m of text.matchAll(/(function )?\bmeasure\(\s*([^'"\s)][^,)]*)/g)) expect([file, m[1]]).toEqual([file, 'function '])
    }
    const { container } = renderAt('/privacy', <PrivacyPage />)
    for (const name of found) expect(container.textContent).toContain(name)
  })

  it('describes every localStorage key the app writes', () => {
    const { getByTestId, container } = renderAt('/privacy', <PrivacyPage />)
    const storage = getByTestId('storage-keys').textContent
    for (const key of STORAGE_KEYS) expect(storage).toContain(key)
    for (const key of SESSION_KEYS) { expect(container.textContent).toContain(key); expect(storage).not.toContain(key) }
    expect(storage).toMatch(/Never the message text/)
    expect(storage).toContain('sb-…-auth-token-code-verifier') // written by the sign-in library
  })

  it('every literal storage key in src/ is in the reviewed list', () => {
    const found = new Set()
    for (const [, text] of sources) {
      for (const m of text.matchAll(/(?:\bKEY|_KEY|_PREFIX)\s*=\s*['"]([^'"]+)['"]/g)) found.add(m[1])
      for (const m of text.matchAll(/(?:local|session)Storage\.setItem\(\s*['"`]([A-Za-z_:-]+)/g)) found.add(m[1])
    }
    // SENT_EVENT-style names are not storage keys.
    const keys = [...found].filter((k) => !/:changed$/.test(k))
    for (const key of keys) expect([key, [...STORAGE_KEYS, ...SESSION_KEYS].some((k) => key === k || key.startsWith(k))]).toEqual([key, true])
  })
})
