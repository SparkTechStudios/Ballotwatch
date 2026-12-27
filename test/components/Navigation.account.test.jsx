import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'

// The masthead is the website's, for visitors, and lists public pages only: a
// "Sign in" text link that returns to the current page, and "Find my reps"
// opens the lookup. The landing page never shows signed-in state. A signed-in
// reader has the platform's menu (what is in it: Platform.reach.test.jsx),
// whose "Account" opens a sheet (appearance, sign out).

const state = vi.hoisted(() => ({ user: null, signOut: null }))

vi.mock('../../src/context/AuthContext', () => ({
  useAuth: () => ({ user: state.user, signOut: state.signOut }),
}))

import Navigation from '../../src/components/Navigation'

function Where() {
  const loc = useLocation()
  const navigate = useNavigate()
  return <output data-testid="where" onClick={() => navigate(-1)}>{loc.pathname}</output>
}

// The last path is the page the reader is on; the ones before it are behind Back.
function renderAt(...paths) {
  return render(
    <MemoryRouter initialEntries={paths}>
      <Navigation />
      <Routes><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  state.user = null
  state.signOut = null
})

const accountLinks = (c) => [...c.querySelectorAll('.nav-account, .topnav-account-mobile')]
const cta = (c) => c.querySelector('.topbar-right a.btn-primary')

describe('Navigation', () => {
  it('the open phone menu keeps focus: the page behind it is inert until it closes', () => {
    const { container, getByRole, getByTestId } = renderAt('/about')
    const page = getByTestId('where')
    const bubble = document.body.appendChild(document.createElement('span'))   // where Term.jsx puts a definition
    fireEvent.click(getByRole('button', { name: 'Open menu' }))
    expect(page.inert).toBe(true)
    expect(bubble.inert).toBe(true)
    expect(container.querySelector('.bw-masthead').inert).not.toBe(true)
    expect(document.activeElement.textContent).toBe('Members')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(page.inert).toBe(false)
    expect(bubble.inert).toBe(false)
    expect(document.activeElement).toBe(getByRole('button', { name: 'Open menu' }))
    bubble.remove()
  })

  it.each([['The government', '/government'], ['Find my reps', '/find-my-representative'], ['BallotWatch home', '/']])(
    'the open phone menu closes on a link to the page the reader is on: %s', (name, path) => {
      const { getByRole, getAllByRole, getByTestId } = renderAt(path)
      fireEvent.click(getByRole('button', { name: 'Open menu' }))
      getAllByRole('link', { name }).forEach((link) => {
        if (!document.querySelector('.open-mobile')) fireEvent.click(getByRole('button', { name: 'Open menu' }))
        fireEvent.click(link)
        expect(document.querySelector('.open-mobile')).toBe(null)
        expect(getByTestId('where').inert).toBe(false)
        expect(document.body.classList.contains('nav-sheet-open')).toBe(false)
      })
    })

  it('the open phone menu closes when Back only changes the spot on the page', () => {
    const { getByRole, getByTestId } = renderAt('/open', '/open#download')
    fireEvent.click(getByRole('button', { name: 'Open menu' }))
    expect(document.querySelector('.open-mobile')).not.toBe(null)
    fireEvent.click(getByTestId('where'))
    expect(document.querySelector('.open-mobile')).toBe(null)
    expect(getByTestId('where').inert).toBe(false)
  })

  it('signed out: Sign in returns to the current page and Find my reps opens the lookup', () => {
    const { container } = renderAt('/vote/119/house/2/295?x=1')
    const links = accountLinks(container)
    expect(links).toHaveLength(2)   // desktop + mobile menu
    links.forEach((a) => {
      expect(a.textContent).toBe('Sign in')
      expect(a.getAttribute('href')).toBe(`/auth?next=${encodeURIComponent('/vote/119/house/2/295?x=1')}`)
    })
    expect(cta(container).textContent).toBe('Find my reps')
    expect(cta(container).getAttribute('href')).toBe('/find-my-representative')
  })

  it('on /auth itself, Sign in keeps the current ?next= and Find my reps opens the lookup', () => {
    const { container } = renderAt('/auth?next=%2Fbills')
    accountLinks(container).forEach((a) => expect(a.getAttribute('href')).toBe('/auth?next=%2Fbills'))
    expect(cta(container).getAttribute('href')).toBe('/find-my-representative')
    cleanup()
    const plain = renderAt('/auth').container
    accountLinks(plain).forEach((a) => expect(a.getAttribute('href')).toBe('/auth'))
    expect(cta(plain).getAttribute('href')).toBe('/find-my-representative')
  })

  it('returns from /auth to the lookup with its study invitation', () => {
    const next = '/find-my-representative?joinPilot=2027-01-11'
    const { container } = renderAt('/auth?next=' + encodeURIComponent(next))
    expect(cta(container).getAttribute('href')).toBe(next)
  })

  it('signed in: Account in the platform’s menu opens a sheet with appearance and sign out', async () => {
    state.user = { id: 'u1', email: 'a@b.c' }
    state.signOut = vi.fn().mockResolvedValue({ error: null })
    const { container, getByTestId, getByRole, queryByRole } = renderAt('/all')
    expect(accountLinks(container)).toHaveLength(0)
    expect(queryByRole('dialog')).toBeNull()

    fireEvent.click(getByRole('button', { name: /^Account/ }))
    const sheet = getByRole('dialog')
    expect(sheet.textContent).toContain('a@b.c')

    // Light is the default; dark is a choice made here and saved.
    fireEvent.click(getByRole('button', { name: 'Dark' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    expect(localStorage.getItem('bw-theme')).toBe('dark')
    fireEvent.click(getByRole('button', { name: 'Light' }))
    expect(document.documentElement.getAttribute('data-theme')).toBe('light')

    fireEvent.click(getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(getByTestId('where').textContent).toBe('/'))
    expect(state.signOut).toHaveBeenCalledTimes(1)
  })

  it.each(['/', '/auth/reset', '/auth/callback?error=access_denied'])('the landing page and the sign-in pages never show signed-in state: %s', (path) => {
    state.user = { id: 'u1', email: 'a@b.c' }
    const { container } = renderAt(path)
    expect(accountLinks(container)).toHaveLength(2)
    accountLinks(container).forEach((a) => expect(a.textContent).toBe('Sign in'))
    expect(container.textContent).not.toMatch(/Account|Sign out/)
  })

  it('the mobile menu closes on Escape and says whether it is open', () => {
    const { container } = renderAt('/all')
    const burger = container.querySelector('.nav-burger')
    expect(burger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(burger)
    expect(burger.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('nav.topnav').className).toContain('open-mobile')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(burger.getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps the website’s row to five public pages, with no offices page or This week and no announcement strip', () => {
    const { container } = renderAt('/')
    const main = [...container.querySelectorAll('nav.topnav > a')].map((a) => a.getAttribute('href'))
    expect(main).toEqual(['/members', '/how-it-works', '/government', '/ask-your-ai', '/developers'])
    expect(container.textContent).not.toMatch(/Bills|Methodology|API/)
    expect(container.querySelector('.announce')).toBeNull()
  })
})

describe('the platform’s menu on a smaller window', () => {
  beforeEach(() => { state.user = { id: 'u1', email: 'a@b.c' }; state.signOut = vi.fn() })
  const menu = () => document.querySelector('#platform-menu')

  it('opens as a sheet that keeps focus, and gives it back on Escape', () => {
    const { container, getByRole, getByTestId } = renderAt('/bills')
    const button = getByRole('button', { name: 'Open menu' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(menu().className).toContain('is-open')
    expect(getByTestId('where').inert).toBe(true)
    expect(container.querySelector('.platform-nav').inert).not.toBe(true)
    expect(document.activeElement.textContent).toBe('My reps')
    // The tabs of a phone say the same as the open menu, so they make room.
    expect(container.querySelector('.platform-tabs')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(menu().className).not.toContain('is-open')
    expect(getByTestId('where').inert).toBe(false)
    expect(document.activeElement).toBe(button)
    expect(container.querySelector('.platform-tabs')).not.toBeNull()
  })

  it.each([['Members of Congress', '/all'], ['Bills', '/bills'], ['District map', '/map']])('closes on a link, also to the page the reader is on: %s', (name, path) => {
    const { getByRole, getByTestId } = renderAt('/bills')
    fireEvent.click(getByRole('button', { name: 'Open menu' }))
    fireEvent.click([...menu().querySelectorAll('a')].find((a) => a.textContent === name))
    expect(getByTestId('where').textContent).toBe(path)
    expect(menu().className).not.toContain('is-open')
    expect(getByTestId('where').inert).toBe(false)
  })

  it('gives way to the account sheet, which keeps focus the same way', () => {
    const { getByRole, getByTestId } = renderAt('/bills')
    fireEvent.click(getByRole('button', { name: 'Open menu' }))
    fireEvent.click(getByRole('button', { name: /^Account/ }))
    expect(menu().className).not.toContain('is-open')
    expect(getByRole('dialog').textContent).toContain('a@b.c')
    expect(document.activeElement).toBe(getByRole('dialog'))
    // The page, the bar and the tabs behind it.
    for (const el of [getByTestId('where'), menu(), ...document.querySelectorAll('.platform-bar, .platform-tabs')]) expect(el.inert).toBe(true)
    fireEvent.click(getByRole('button', { name: 'Done' }))
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(0)
    for (const el of [getByTestId('where'), menu(), ...document.querySelectorAll('.platform-bar, .platform-tabs')]) expect(el.inert).toBe(false)
  })
})
