import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'

// The sign-in page: email/password sign in and sign up, the ?next= round trip,
// the "check your email" state when sign-up returns no session, and the Google
// button, shown only when the Supabase settings endpoint says Google is on.

const auth = vi.hoisted(() => ({ user: null, loading: false, signIn: null, signUp: null, signInWithGoogle: null }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => auth }))
const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import Auth from '../../src/components/Auth'
import PrivacyPage from '../../src/components/PrivacyPage'
import TermsPage from '../../src/components/TermsPage'
import { getUserAddress, holdAddress } from '../../src/services/userService'

function Where() {
  const loc = useLocation()
  return <output data-testid="where">{`${loc.pathname}${loc.search}`}</output>
}

function renderAt(path) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/auth" element={<Auth />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  )
}

function fill(email = 'a@b.co', password = 'secret1') {
  fireEvent.change(screen.getByLabelText(/email/i), { target: { value: email } })
  fireEvent.change(screen.getByLabelText(/password/i), { target: { value: password } })
}

const submit = () => fireEvent.submit(document.querySelector('.auth-form'))
// Creating an account opens the terms: to the end of them, then "Agree".
const agree = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Scroll to bottom' }))
  fireEvent.click(screen.getByRole('button', { name: 'Agree' }))
}
const signUp = () => { submit(); agree() }
const settled = () => new Promise((r) => setTimeout(r, 0))

beforeEach(() => {
  localStorage.removeItem('bw-agreed-terms')
  auth.user = null
  auth.loading = false
  auth.signIn = vi.fn()
  auth.signUp = vi.fn()
  auth.signInWithGoogle = vi.fn()
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co')
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ external: { google: false } }) }))
  // jsdom lays nothing out: a scroll arrives where it was sent, and says so.
  Element.prototype.scrollTo = function scrollTo({ top }) { this.scrollTop = top; fireEvent.scroll(this) }
})

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

// Value: protects=the address of somebody who left a sign-up unfinished on a shared browser;
//   fails_when=another account signing in, here or in another tab, gets that address, or the person who finishes loses it;
//   why_new=the address lookup is public again; seam=page + localStorage
describe('Auth: an address waiting for this sign-up', () => {
  const address = { street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' }
  const page = '/auth?mode=signup&next=%2Fmy-representative%3Fkept%3Dmine'
  const tree = (path) => (
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/auth" element={<Auth />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  )
  beforeEach(() => { localStorage.clear(); track.mockReset(); holdAddress(address, 'mine') })
  afterEach(() => localStorage.clear())

  it('is saved when the sign-up is finished, also when the session arrives before the answer', async () => {
    let answer
    auth.signUp.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    const { rerender } = render(tree(page))
    fill()
    signUp()
    auth.user = { id: 'a' }
    rerender(tree(page))
    expect(screen.queryByTestId('where')).toBeNull()
    const now = new Date().toISOString()
    answer({ data: { session: {}, user: { identities: [{}], created_at: now, last_sign_in_at: now } }, error: null })
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/my-representative?kept=mine'))
    expect(getUserAddress()).toEqual(address)
    expect(track.mock.calls).toEqual([['signup_opened', { from: 'lookup' }], ['signed_up', { method: 'email', from: 'lookup' }]])
  })

  it('is not taken by an account that signed in from another tab', () => {
    const { rerender } = render(tree(page))
    auth.user = { id: 'b' }
    rerender(tree(page))
    expect(screen.getByTestId('where').textContent).toBe('/my-representative?kept=mine')
    expect(getUserAddress()).toBeNull()
    expect(track.mock.calls).toEqual([['signup_opened', { from: 'lookup' }]]) // the sign-in is counted in its own tab
  })

  it('is not taken from the "check your email" page by an account in another tab', async () => {
    auth.signUp.mockResolvedValue({ data: { session: null }, error: null })
    const { rerender } = render(tree(page))
    fill()
    signUp()
    await screen.findByText(/check your email/i)
    auth.user = { id: 'b' }
    rerender(tree(page))
    expect(screen.getByTestId('where')).toBeTruthy()
    expect(getUserAddress()).toBeNull()
  })

  it('never leaves the page stuck when Google was started here and the sign-in finished in another tab', async () => {
    fetch.mockResolvedValue({ ok: true, json: async () => ({ external: { google: true } }) })
    auth.signInWithGoogle.mockResolvedValue({ error: null })
    const { rerender } = render(tree(page))
    fireEvent.click(await screen.findByRole('button', { name: /continue with google/i }))
    agree()
    await waitFor(() => expect(auth.signInWithGoogle).toHaveBeenCalled())
    auth.user = { id: 'a' }
    rerender(tree(page))
    expect(screen.getByTestId('where').textContent).toBe('/my-representative?kept=mine')
  })

  it('is thrown away when somebody signs in from the nav', async () => {
    auth.signIn.mockResolvedValue({ error: null })
    renderAt('/auth')
    fill()
    submit()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/my-representative'))
    expect(getUserAddress()).toBeNull()
    expect(localStorage.getItem('bw-pending-address')).toBeNull()
  })
})

describe('Auth: email and password', () => {
  it('signs in and honours a safe ?next= path', async () => {
    auth.signIn.mockResolvedValue({ error: null })
    renderAt('/auth?next=%2Fbill%2F119%2Fhr%2F1%3Fx%3D1')
    fill()
    submit()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/bill/119/hr/1?x=1'))
    expect(auth.signIn).toHaveBeenCalledWith('a@b.co', 'secret1')
  })

  it('ignores a protocol-relative ?next= and falls back to /my-representative', async () => {
    auth.signIn.mockResolvedValue({ error: null })
    renderAt('/auth?next=%2F%2Fevil.example')
    fill()
    submit()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/my-representative'))
  })

  it('treats a ?next= back to /auth as the default, so sign-in cannot loop', async () => {
    auth.signIn.mockResolvedValue({ error: null })
    renderAt('/auth?next=%2Fauth%3Fnext%3D%252Fbills')
    fill()
    submit()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/my-representative'))
  })

  it('sends an already signed-in reader straight to ?next=', () => {
    auth.user = { id: 'u1' }
    renderAt('/auth?next=%2Fbills')
    expect(screen.getByTestId('where').textContent).toBe('/bills')
  })

  it('keeps showing the form while the session is still loading', () => {
    auth.user = { id: 'u1' }
    auth.loading = true
    renderAt('/auth?next=%2Fbills')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome Back')
  })

  it('tells search engines not to index the sign-in page', async () => {
    renderAt('/auth')
    await waitFor(() => expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex'))
  })

  it('shows the error for a wrong password and stays on the page', async () => {
    auth.signIn.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    renderAt('/auth')
    fill()
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe('That email and password do not match.')
    expect(screen.queryByTestId('where')).toBeNull()
    expect(screen.getByRole('button', { name: 'Sign in' })).not.toBeDisabled()
  })

  it('shows a generic error when sign-in throws', async () => {
    auth.signIn.mockRejectedValue(new Error('network'))
    renderAt('/auth')
    fill()
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe('Something went wrong. Please try again.')
  })

  it('sign-up without a session asks the reader to confirm by email and does not navigate', async () => {
    track.mockReset()
    const now = new Date().toISOString()
    auth.signUp.mockResolvedValue({ data: { user: { id: 'u1', identities: [{}], created_at: now, confirmation_sent_at: now }, session: null }, error: null })
    renderAt('/auth?next=%2Fbills')
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Create Your Account')
    fill('new@b.co', 'secret2')
    signUp()
    expect((await screen.findByRole('status')).textContent).toBe('Check your email to confirm your account, then sign in.')
    expect(screen.queryByTestId('where')).toBeNull()
    // Back in sign-in mode with the password cleared.
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome Back')
    expect(screen.getByLabelText(/password/i).value).toBe('')
    expect(auth.signUp).toHaveBeenCalledWith('new@b.co', 'secret2', '/bills')
    // The account is counted here. The first sign-in, right after confirming, is only a sign-in.
    auth.signIn.mockResolvedValue({ data: { session: { user: { created_at: now, confirmed_at: now, last_sign_in_at: now } } }, error: null })
    fill('new@b.co', 'secret2')
    submit()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/bills'))
    expect(track.mock.calls).toEqual([['signup_opened', { from: 'other' }], ['signed_up', { method: 'email', from: 'other' }], ['signed_in', { method: 'email' }]])
  })

  it('sign-up with a session goes straight to ?next=', async () => {
    auth.signUp.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null })
    renderAt('/auth?next=%2Fbills')
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    fill()
    signUp()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/bills'))
  })

  it('switching mode clears a previous error', async () => {
    auth.signIn.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    renderAt('/auth')
    fill()
    submit()
    await screen.findByRole('alert')
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

// Value: protects=how many people stop at the sign-up: those who got to the form, without those who made an account;
//   fails_when=a reader who only signs in counts, one who has an account counts, or one opening counts twice;
//   why_new=only finished sign-ups were counted; seam=page + the analytics call
describe('Auth: counting who opens the sign-up', () => {
  beforeEach(() => track.mockReset())

  it.each([
    ['to save what a lookup found', '/auth?mode=signup&next=%2Fmy-representative%3Fkept%3Dmine', 'lookup'],
    ['from anywhere else', '/auth?mode=signup&next=%2Fbills', 'other'],
  ])('counts the form once when it opens %s', async (_, path, from) => {
    auth.signUp.mockResolvedValue({ data: null, error: { message: 'User already registered' } })
    renderAt(path)
    fill()
    signUp()
    await screen.findByRole('alert')
    expect(track.mock.calls).toEqual([['signup_opened', { from }]])
  })

  it('counts the sign-in page only once its reader asks for an account', () => {
    renderAt('/auth?next=%2Fbills')
    fill()
    expect(track).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sign up' }))
    expect(track.mock.calls).toEqual([['signup_opened', { from: 'other' }]])
  })

  it('counts nothing more when its reader goes on to sign in from the footer', () => {
    render(
      <HelmetProvider>
        <MemoryRouter initialEntries={['/auth?mode=signup&next=%2Fmy-representative%3Fkept%3Dmine']}>
          <Routes><Route path="/auth" element={<Auth />} /></Routes>
          <Link to="/auth">Footer</Link>
        </MemoryRouter>
      </HelmetProvider>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Footer' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome Back')
    expect(track.mock.calls).toEqual([['signup_opened', { from: 'lookup' }]])
  })

  it.each([['whose session is still loading', { loading: true }], ['who is signed in', { user: { id: 'a' } }]])('does not count a reader %s', (_, state) => {
    Object.assign(auth, state)
    renderAt('/auth?mode=signup&next=%2Fbills')
    expect(track).not.toHaveBeenCalled()
  })
})

describe('Auth: sign-up link and password reset', () => {
  it('opens the create-account form from ?mode=signup and keeps ?next=', async () => {
    auth.signUp.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null })
    renderAt('/auth?mode=signup&next=%2Fbills')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Create Your Account')
    fill('new@b.co', 'secret2')
    signUp()
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/bills'))
    expect(auth.signUp).toHaveBeenCalledWith('new@b.co', 'secret2', '/bills')
  })

  it('emails a reset link and answers the same whether or not the address has an account', async () => {
    auth.resetPassword = vi.fn().mockResolvedValue({ error: null })
    renderAt('/auth')
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Reset Your Password')
    expect(screen.queryByLabelText(/password/i)).toBeNull()
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'a@b.co' } })
    submit()
    expect((await screen.findByRole('status')).textContent).toBe('If that email has an account, a reset link is on its way.')
    expect(auth.resetPassword).toHaveBeenCalledWith('a@b.co')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welcome Back')
  })

  it('tells someone who signs up twice to sign in instead', async () => {
    auth.signUp.mockResolvedValue({ data: null, error: { message: 'User already registered' } })
    renderAt('/auth?mode=signup')
    fill()
    signUp()
    expect((await screen.findByRole('alert')).textContent).toBe('That email already has an account. Sign in instead.')
  })
})

describe('Auth: agreeing to the terms', () => {
  const words = (el) => el.textContent.replace(/\s+/g, ' ')
  const page = (Page) => {
    const { container, unmount } = render(<HelmetProvider><MemoryRouter><Page /></MemoryRouter></HelmetProvider>)
    const text = words(container)
    unmount()
    return text
  }

  it('shows every word of both pages, and makes the account only after the end was reached and "Agree" was pressed', async () => {
    const terms = page(TermsPage).replace('Terms Of Use', '').replace('Privacy noticeContact', '')
    const privacy = page(PrivacyPage).replace('Privacy Notice', '').replace('Terms of useContact', '')
    auth.signUp.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null })
    renderAt('/auth?mode=signup&next=%2Fbills')
    fill('new@b.co', 'secret2')
    submit()

    const sheet = screen.getByRole('dialog', { name: 'Terms of use and privacy notice' })
    const shown = words(sheet).replaceAll('Privacy noticeContact', '').replaceAll('Terms of useContact', '')
    expect(shown).toContain(terms)
    expect(shown).toContain(privacy)
    expect(screen.queryByRole('button', { name: 'Agree' })).toBeNull()

    const button = screen.getByRole('button', { name: 'Scroll to bottom' })
    fireEvent.click(button)
    expect(button.textContent).toBe('Agree') // the same button, so focus stays
    fireEvent.click(button, { detail: 2 }) // the second click of a double click
    // Enter still held down from "Scroll to bottom": the browser may not turn it into a click.
    expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true)
    expect(auth.signUp).not.toHaveBeenCalled()

    fireEvent.click(button)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/bills'))
    expect(auth.signUp).toHaveBeenCalledTimes(1)
  })

  it('goes back to the filled form on "Cancel" and makes no account', () => {
    renderAt('/auth?mode=signup')
    fill('new@b.co', 'secret2')
    submit()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByLabelText(/email/i).value).toBe('new@b.co')
    expect(auth.signUp).not.toHaveBeenCalled()
  })

  it('opens a link of the text beside the sign-up', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    renderAt('/auth?mode=signup')
    fill()
    submit()
    fireEvent.click(screen.getByRole('link', { name: 'corrections process' }))
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/\/methodology\/corrections$/), '_blank', 'noopener')
    expect(screen.getByRole('dialog')).toBeTruthy()
    open.mockRestore()
  })

  it('never asks on signing in with email', async () => {
    auth.signIn.mockResolvedValue({ error: { message: 'Invalid login credentials' } })
    renderAt('/auth')
    fill()
    submit()
    expect(screen.queryByRole('dialog')).toBeNull()
    await screen.findByRole('alert')
  })

  it('asks before Google after somebody agreed for an account with email that was not made', async () => {
    fetch.mockResolvedValue({ ok: true, json: async () => ({ external: { google: true } }) })
    auth.signUp.mockResolvedValue({ data: null, error: { message: 'Password should be at least 6 characters' } })
    renderAt('/auth?mode=signup')
    fill()
    signUp()
    await screen.findByRole('alert')
    cleanup()
    renderAt('/auth')
    fireEvent.click(await screen.findByRole('button', { name: /Continue with Google/ }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(auth.signInWithGoogle).not.toHaveBeenCalled()
  })

  // Google makes an account for whoever has none, also under "Sign in".
  it.each(['/auth', '/auth?mode=signup'])('asks before Google can make an account (%s), and once agreed no more on signing in', async (path) => {
    fetch.mockResolvedValue({ ok: true, json: async () => ({ external: { google: true } }) })
    auth.signInWithGoogle.mockResolvedValue({ error: null })
    const google = async () => fireEvent.click(await screen.findByRole('button', { name: /Continue with Google/ }))
    renderAt(path)
    await google()
    expect(auth.signInWithGoogle).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await google()
    expect(auth.signInWithGoogle).not.toHaveBeenCalled()
    agree()
    await waitFor(() => expect(auth.signInWithGoogle).toHaveBeenCalledTimes(1))
    expect(auth.signUp).not.toHaveBeenCalled()
    cleanup()

    renderAt('/auth')
    await google()
    await waitFor(() => expect(auth.signInWithGoogle).toHaveBeenCalledTimes(2))
    cleanup()

    // Newer terms are asked for again.
    localStorage.setItem('bw-agreed-terms', 'January 1, 2020')
    renderAt('/auth')
    await google()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(auth.signInWithGoogle).toHaveBeenCalledTimes(2)
  })
})

describe('Auth: Google provider gating', () => {
  it('hides the Google button when the settings fetch fails, is not ok, or Google is off', async () => {
    for (const impl of [
      () => Promise.reject(new Error('offline')),
      () => Promise.resolve({ ok: false, json: async () => ({ external: { google: true } }) }),
      () => Promise.resolve({ ok: true, json: async () => ({ external: { google: false } }) }),
    ]) {
      fetch.mockImplementation(impl)
      renderAt('/auth')
      await waitFor(() => expect(fetch).toHaveBeenCalled())
      await settled()
      expect(screen.queryByRole('button', { name: /Continue with Google/ })).toBeNull()
      cleanup()
      fetch.mockClear()
    }
  })

  it('asks the project settings endpoint with the anon key, shows the button when Google is on, and passes ?next=', async () => {
    fetch.mockResolvedValue({ ok: true, json: async () => ({ external: { google: true } }) })
    auth.signInWithGoogle.mockResolvedValue({ error: { message: 'Provider is not enabled' } })
    renderAt('/auth?next=%2Fmap')
    const btn = await screen.findByRole('button', { name: /Continue with Google/ })
    expect(fetch).toHaveBeenCalledWith('https://proj.supabase.co/auth/v1/settings', { headers: { apikey: 'anon-key' } })
    fireEvent.click(btn)
    agree()
    expect((await screen.findByRole('alert')).textContent).toBe('Provider is not enabled')
    expect(auth.signInWithGoogle).toHaveBeenCalledWith('/map')
  })

  it('never calls the settings endpoint without Supabase config', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    renderAt('/auth')
    await settled()
    expect(fetch).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /Continue with Google/ })).toBeNull()
  })
})
