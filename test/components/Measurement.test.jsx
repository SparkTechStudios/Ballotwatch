// Value: protects=page views: every page a reader ends up on is counted once, and readable by kind;
//   fails_when=a redirect counts twice (also with a slow session), a page is missed, or a new route has no kind; why_new=views were counted by address only; seam=window.va
import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'

const auth = vi.hoisted(() => ({ user: null, loading: false }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => auth }))

import Measurement, { ACCOUNT_PAGES } from '../../src/components/Measurement'
import { countedPath, pageKind } from '../../src/utils/pageKind'
import { leavingState } from '../../src/utils/usePlatform'

let go
function Page() { go = useNavigate(); return null }
const views = () => window.va.mock.calls.filter(([type]) => type === 'pageview').map(([, view]) => [view.path, view.route])
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
const app = () => (
  <BrowserRouter>
    <Routes>
      {['/', '/auth', '/auth/callback', '/bills', '/developers/keys', '/privacy', '/politician/:id'].map((path) => <Route key={path} path={path} element={<Page />} />)}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <Measurement />
  </BrowserRouter>
)
const open = (at) => { window.history.replaceState(null, '', at); return render(app()) }

beforeEach(() => { auth.user = null; auth.loading = false; window.va = vi.fn() })
afterEach(() => { cleanup(); delete window.va; document.head.querySelectorAll('script').forEach((s) => s.remove()) })

describe('page views', () => {
  it('counts every page once, with its address and its kind', async () => {
    open('/politician/C001088-christopher-coons'); await settle()
    act(() => go('/politician/H001061-john-hoeven')); await settle()
    act(() => go('/politician/H001061-john-hoeven?from=x')); await settle()
    act(() => go('/politician/V000081-nydia velázquez')); await settle()
    act(() => go('/')); await settle()
    expect(views()).toEqual([
      ['/politician/C001088-christopher-coons', '/politician/[bioguideId]'],
      ['/politician/H001061-john-hoeven', '/politician/[bioguideId]'],
      ['/politician/V000081-nydia%20vel%C3%A1zquez', '/politician/[bioguideId]'],
      ['/', '/'],
    ])
    expect(document.head.querySelector('script').dataset.disableAutoTrack).toBe('1')
  })

  it('counts where a redirect leads, not the page that redirects', async () => {
    open('/no-such-page'); await settle()
    expect(views()).toEqual([['/', '/']])
  })

  it('counts the landing page for whoever is signing out, once, and for nobody who is signed in', async () => {
    auth.user = { id: 'a', last_sign_in_at: '2026-12-27T12:00:00Z' }
    const { rerender } = open('/'); await settle()
    expect(views()).toEqual([])
    act(() => go('/', { state: leavingState(auth.user) })); await settle()
    expect(views()).toEqual([['/', '/']])
    // The session ends a little later. Somebody who has signed in again since and comes back here goes on to the platform.
    auth.user = null
    rerender(app()); await settle()
    act(() => go('/privacy')); await settle()
    auth.user = { id: 'a', last_sign_in_at: '2026-12-27T13:00:00Z' }
    act(() => go(-1))
    await waitFor(() => expect(window.location.pathname).toBe('/')); await settle()
    expect(views()).toEqual([['/', '/'], ['/privacy', '/privacy']])
  })

  it('counts a page that needs an account once it can be shown', async () => {
    const { rerender } = open('/bills'); await settle()
    expect(views()).toEqual([])
    auth.user = { id: 'a' }
    rerender(app()); await settle()
    expect(views()).toEqual([['/bills', '/bills']])
  })

  // However long the session takes to load.
  it.each(['/auth?next=%2Fprivacy', '/%61uth/?next=%2Fprivacy', '/auth/callback?code=c&next=%2Fprivacy'])('does not count %s for a reader it sends on', async (at) => {
    auth.loading = true
    const { rerender } = open(at); await settle()
    expect(views()).toEqual([])
    auth.loading = false; auth.user = { id: 'a' }
    rerender(app()); await settle()
    act(() => go('/privacy', { replace: true })); await settle()
    expect(views()).toEqual([['/privacy', '/privacy']])
  })

  it('counts a sign-in that had to stop like any other page, also with Back and Forward', async () => {
    const at = '/auth/callback?code=c'
    open(at); await settle()
    expect(views()).toEqual([])
    const counted = (...paths) => waitFor(() => expect(views().map(([path]) => path)).toEqual(paths))
    act(() => go(at, { replace: true, state: { stopped: true } })); await counted('/auth/callback')
    act(() => go('/auth')); await counted('/auth/callback', '/auth')
    act(() => go(-1)); await counted('/auth/callback', '/auth', '/auth/callback')
    act(() => go(1)); await counted('/auth/callback', '/auth', '/auth/callback', '/auth')
  })

  it('counts the sign-in page for a reader who has to sign in there', async () => {
    auth.loading = true
    const { rerender } = open('/developers/keys'); await settle()
    auth.loading = false
    rerender(app()); await settle()
    act(() => go('/auth?next=%2Fdevelopers%2Fkeys', { replace: true })); await settle()
    expect(views()).toEqual([['/auth', '/auth']])
  })

  it('knows every page that sends signed-out readers to sign in by itself', () => {
    const own = readdirSync('src/components').filter((f) => f.endsWith('.jsx'))
      .flatMap((f) => [...readFileSync(`src/components/${f}`, 'utf8').matchAll(/navigate\(`\/auth\?next=\$\{encodeURIComponent\('([^']+)'\)/g)].map((m) => m[1]))
    expect(own.sort()).toEqual([...ACCOUNT_PAGES].sort())
  })

  it('sends no sign-in code with anything it counts', async () => {
    open('/privacy?code=c'); await settle()
    const [, trim] = window.va.mock.calls.find(([type]) => type === 'beforeSend')
    expect(trim({ type: 'pageview', url: 'https://x.test/privacy?code=c' }).url).toBe('https://x.test/privacy')
    // The requests' own Referer header names only the site.
    expect(readFileSync('index.html', 'utf8')).toMatch(/<head>\s*<meta charset="UTF-8" \/>\s*<!--[^>]*-->\s*<meta name="referrer" content="strict-origin" \/>/)
  })
})

describe('kinds of page', () => {
  const routes = [...readFileSync('src/App.jsx', 'utf8').matchAll(/<Route path="([^"*]+)"/g)].map((m) => m[1])
  it('covers every page in the app', () => {
    expect(routes.length).toBeGreaterThan(40)
    for (const route of routes) {
      expect(pageKind(route.replace(/:\w+/g, 'x1'))).toBe(route.replace(/:(\w+)/g, '[$1]'))
    }
  })

  it('counts a real address as it is, so each member, bill, vote and article can be told apart', () => {
    const real = {
      bioguideId: 'V000081-nydia-velazquez', congress: '119', billType: 'hconres', number: '10545', chamber: 'senate', session: '2', roll: '340',
      code: 'hsag00', momentSlug: 'aca-passage-2009', deskId: '24', sessionId: '0b0f6c1e-1f7a-4e0e-9d8e-2f1c5a7b9c3d',
    }
    const slugs = { '/blog/:slug': 'why-voter-turnout-drops-midterms', '/methodology/:slug': 'corrections', '/incoming-congress/:slug': 'gabe-firment' }
    for (const route of routes) {
      const address = route.replace(/:(\w+)/g, (_, name) => real[name] || slugs[route])
      expect(countedPath(address)).toBe(address)
    }
  })
})
