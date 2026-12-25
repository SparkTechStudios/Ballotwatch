// Value: protects=page views: every page a reader ends up on is counted once, and readable by kind;
//   fails_when=a redirect counts twice, a page is missed, or a new route has no kind; why_new=views were counted by address only; seam=window.va
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'

const auth = vi.hoisted(() => ({ user: null }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => auth }))

import Measurement, { pageKind } from '../../src/components/Measurement'

let go
function Page() { go = useNavigate(); return null }
const views = () => window.va.mock.calls.filter(([type]) => type === 'pageview').map(([, view]) => [view.path, view.route])
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
const app = () => (
  <BrowserRouter>
    <Routes>
      {['/', '/auth', '/bills', '/politician/:id'].map((path) => <Route key={path} path={path} element={<Page />} />)}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <Measurement />
  </BrowserRouter>
)
const open = (at) => { window.history.replaceState(null, '', at); return render(app()) }

beforeEach(() => { auth.user = null; window.va = vi.fn() })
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

  it('counts a page that needs an account once it can be shown', async () => {
    const { rerender } = open('/bills'); await settle()
    expect(views()).toEqual([])
    auth.user = { id: 'a' }
    rerender(app()); await settle()
    expect(views()).toEqual([['/bills', '/bills']])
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
})
