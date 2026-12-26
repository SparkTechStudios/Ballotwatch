import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import AuthCallback from '../../src/components/AuthCallback'
import { getUserAddress, holdAddress } from '../../src/services/userService'

const { authMock, invoke } = vi.hoisted(() => ({
  invoke: vi.fn(),
  authMock: {
    updateUser: vi.fn(),
    signOut: vi.fn(),
    exchangeCodeForSession: vi.fn(),
    setSession: vi.fn(),
    getSession: vi.fn(),
  },
}))

vi.mock('../../src/lib/supabase', () => ({
  supabase: { auth: authMock, functions: { invoke } },
}))

function AuthPage() {
  const loc = useLocation()
  return <div>{`Sign in page ${loc.pathname}${loc.search}`}</div>
}

let place
function Place() { place = useLocation(); return null }

function renderAt(path) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Place />
        <Routes>
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/auth/reset" element={<div>Reset destination</div>} />
          <Route path="/briefings" element={<div>Briefings destination</div>} />
          <Route path="/my-representative" element={<div>Representative destination</div>} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  )
}

describe('AuthCallback', () => {
  afterEach(cleanup)

  beforeEach(() => {
    authMock.exchangeCodeForSession.mockReset()
    authMock.setSession.mockReset()
    authMock.getSession.mockReset()
    authMock.exchangeCodeForSession.mockResolvedValue({ error: null })
    authMock.setSession.mockResolvedValue({ error: null })
    authMock.getSession.mockResolvedValue({
      data: { session: { access_token: 'token', user: { id: 'user-1' } } },
      error: null,
    })
  })

  it('exchanges a PKCE code and navigates to the requested app path', async () => {
    renderAt('/auth/callback?code=oauth-code&next=%2Fbriefings')

    expect(await screen.findByText('Briefings destination')).toBeInTheDocument()
    expect(authMock.exchangeCodeForSession).toHaveBeenCalledWith('oauth-code')
    expect(authMock.setSession).not.toHaveBeenCalled()
  })

  it('saves an address waiting for this sign-up, but only when its own link completes it', async () => {
    const address = { street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' }
    const path = '/auth/callback?code=c&next=%2Fmy-representative%3Fkept%3Dmine'
    localStorage.clear()
    // A used link on a browser where someone else is signed in just continues.
    holdAddress(address, 'mine')
    authMock.exchangeCodeForSession.mockResolvedValue({ error: { message: 'code verifier missing' } })
    renderAt(path)
    expect(await screen.findByText('Representative destination')).toBeInTheDocument()
    expect(getUserAddress()).toBeNull()
    cleanup()

    authMock.exchangeCodeForSession.mockResolvedValue({ error: null })
    renderAt(path)
    expect(await screen.findByText('Representative destination')).toBeInTheDocument()
    expect(getUserAddress()).toEqual(address)
    localStorage.clear()
  })

  // Value: protects=the count of sign-ins; fails_when=one that did not finish counts, or a page that stopped a reader does not say so to Measurement.jsx;
  //   why_new=sign-ins were not counted; seam=the analytics call
  it('counts a sign-in once it has finished, and this page only when it stops the reader', async () => {
    track.mockReset()
    authMock.exchangeCodeForSession.mockResolvedValue({ data: { session: { user: {} } }, error: null })
    renderAt('/auth/callback?code=c&next=%2Fbriefings')
    expect(await screen.findByText('Briefings destination')).toBeInTheDocument()
    expect(track.mock.calls).toEqual([['signed_in', { method: 'email' }]])
    expect(place.state).toBeNull()
    cleanup(); track.mockReset()

    authMock.getSession.mockResolvedValue({ data: { session: null }, error: null })
    renderAt('/auth/callback?code=c&next=%2Fbriefings')
    expect(await screen.findByText('Sign-in did not finish. Please try again.')).toBeInTheDocument()
    expect(track).not.toHaveBeenCalled()
    expect([place.pathname + place.search, place.state]).toEqual(['/auth/callback?code=c&next=%2Fbriefings', { stopped: true }])
    expect(authMock.exchangeCodeForSession).toHaveBeenCalledTimes(2) // once each time the page opened
  })

  it('ignores tokens in the URL hash and shows an error', async () => {
    authMock.getSession.mockResolvedValue({ data: { session: null }, error: null })
    renderAt('/auth/callback#access_token=crafted-token&refresh_token=crafted-refresh')

    expect(await screen.findByText('Sign-in did not finish. Please try again.')).toBeInTheDocument()
    expect(authMock.setSession).not.toHaveBeenCalled()
    expect(authMock.exchangeCodeForSession).not.toHaveBeenCalled()
  })

  it('asks the reader to sign in on this device when the code verifier is missing', async () => {
    authMock.exchangeCodeForSession.mockResolvedValue({
      error: new Error('invalid request: both auth code and code verifier should be non-empty'),
    })
    authMock.getSession.mockResolvedValue({ data: { session: null }, error: null })
    renderAt('/auth/callback?code=oauth-code&next=%2Fbriefings')

    expect(await screen.findByText('Your email is confirmed. Sign in on this device to continue.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/auth?next=%2Fbriefings')
  })

  it('continues to next when the code was already used but this device has a session', async () => {
    authMock.exchangeCodeForSession.mockResolvedValue({
      error: new Error('invalid request: both auth code and code verifier should be non-empty'),
    })
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } }, error: null })
    renderAt('/auth/callback?code=used-code&next=%2Fbriefings')

    expect(await screen.findByText('Briefings destination')).toBeInTheDocument()
  })

  it('keeps ?next= on Back to sign in', async () => {
    authMock.exchangeCodeForSession.mockResolvedValue({ error: new Error('Code expired') })
    renderAt('/auth/callback?code=oauth-code&next=%2Fbriefings')

    expect(await screen.findByText('Code expired')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(await screen.findByText('Sign in page /auth?next=%2Fbriefings')).toBeInTheDocument()
  })

  it('shows Google provider errors instead of checking for a missing session', async () => {
    renderAt('/auth/callback?error=access_denied&error_description=Access%20denied')

    expect(await screen.findByText('Sign-in was cancelled or refused by the provider. Please try again.')).toBeInTheDocument()
    expect(screen.queryByText('Access denied')).not.toBeInTheDocument()
    expect(authMock.exchangeCodeForSession).not.toHaveBeenCalled()
    expect(authMock.getSession).not.toHaveBeenCalled()
  })

  // Generated by /ship test coverage audit (2026-11-15).
  // Value: protects=the emailed password-reset link (callback with
  //   next=/auth/reset) lands on the reset page, and in another browser gets
  //   reset-specific help, not "your email is confirmed";
  //   fails_when=/auth/reset stops being an accepted ?next=, or the isReset
  //   branch is dropped so a reset link shows the sign-up confirmation copy;
  //   why_new=every existing case uses next=/briefings, so the reset branch
  //   never runs; ResetPassword.test.jsx starts after the callback;
  //   seam=none;
  //   no_claim=Supabase accepting the code or sending the email (auth client mocked)
  it('lands a password-reset link on the reset page', async () => {
    track.mockReset()
    authMock.exchangeCodeForSession.mockResolvedValue({ data: { session: { user: {} } }, error: null })
    renderAt('/auth/callback?code=reset-code&next=%2Fauth%2Freset')

    expect(await screen.findByText('Reset destination')).toBeInTheDocument()
    expect(authMock.exchangeCodeForSession).toHaveBeenCalledWith('reset-code')
    expect(sessionStorage.getItem('bw-recovery')).toBe('1')
    expect(track).not.toHaveBeenCalled() // a reset is not a sign-in
    sessionStorage.clear()
  })

  it('never sends a failed reset link to the reset page on someone else\'s session', async () => {
    authMock.exchangeCodeForSession.mockResolvedValue({
      error: new Error('invalid request: both auth code and code verifier should be non-empty'),
    })
    authMock.getSession.mockResolvedValue({ data: { session: { user: { id: 'other' } } }, error: null })
    renderAt('/auth/callback?code=reset-code&next=%2Fauth%2Freset')

    expect(await screen.findByText('Open the reset link in the browser where you asked for it, or ask for a new link.')).toBeInTheDocument()
    expect(screen.queryByText('Reset destination')).toBeNull()
    expect(sessionStorage.getItem('bw-recovery')).toBeNull()
  })

  it('tells a reader who opened the reset link in another browser to ask for a new one', async () => {
    authMock.exchangeCodeForSession.mockResolvedValue({
      error: new Error('invalid request: both auth code and code verifier should be non-empty'),
    })
    authMock.getSession.mockResolvedValue({ data: { session: null }, error: null })
    renderAt('/auth/callback?code=reset-code&next=%2Fauth%2Freset')

    expect(await screen.findByText('Open the reset link in the browser where you asked for it, or ask for a new link.')).toBeInTheDocument()
    expect(screen.queryByText(/Your email is confirmed/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/auth')
  })

  // Value: protects=nobody has an account without having seen and agreed to the terms, also when Google made it under "Sign in";
  //   fails_when=a new Google account gets in, is counted or takes an address before "Agree", "Cancel" leaves it there, or somebody who agreed is asked again;
  //   why_new=Google makes the account before we can ask; seam=the Supabase client
  describe('an account Google made', () => {
    const NOW = new Date().toISOString()
    const session = (agreed_to_terms) => ({ provider_token: 'g', user: { id: 'g1', created_at: NOW, last_sign_in_at: NOW, app_metadata: { provider: 'google' }, user_metadata: agreed_to_terms ? { agreed_to_terms } : {} } })
    const arrive = (query = '', s = session()) => {
      authMock.exchangeCodeForSession.mockResolvedValue({ data: { session: s }, error: null })
      authMock.getSession.mockResolvedValue({ data: { session: s }, error: null })
      return renderAt(`/auth/callback?next=%2Fmy-representative%3Fkept%3Dmine${query}&code=c`)
    }
    const address = { street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' }
    beforeEach(() => {
      localStorage.clear(); track.mockReset(); holdAddress(address, 'mine')
      authMock.updateUser.mockReset().mockResolvedValue({ error: null })
      authMock.signOut.mockReset().mockResolvedValue({ error: null })
      invoke.mockReset().mockResolvedValue({ data: { deleted: true }, error: null })
      // jsdom lays nothing out: a scroll arrives where it was sent, and says so.
      Element.prototype.scrollTo = function scrollTo({ top }) { this.scrollTop = top; fireEvent.scroll(this) }
    })
    afterEach(() => localStorage.clear())

    it('waits for its owner to read and agree, then goes on', async () => {
      arrive()
      fireEvent.click(await screen.findByRole('button', { name: 'Scroll to bottom' }))
      expect(screen.queryByText('Representative destination')).toBeNull()
      expect([getUserAddress(), track.mock.calls, authMock.updateUser.mock.calls]).toEqual([null, [], []])
      fireEvent.click(screen.getByRole('button', { name: 'Agree' }))
      expect(await screen.findByText('Representative destination')).toBeInTheDocument()
      expect(authMock.updateUser).toHaveBeenCalledExactlyOnceWith({ data: { agreed_to_terms: expect.stringMatching(/^20\d\d-/) } })
      expect(track.mock.calls).toEqual([['signed_up', { method: 'google' }]])
      expect(getUserAddress()).toEqual(address)
      expect(invoke).not.toHaveBeenCalled()
    })

    it('is deleted when its owner does not agree', async () => {
      arrive()
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
      expect(await screen.findByText(/^Sign in page \/auth/)).toBeInTheDocument()
      expect(invoke).toHaveBeenCalledExactlyOnceWith('delete-account')
      expect(authMock.signOut).toHaveBeenCalledWith({ scope: 'local' })
      expect([getUserAddress(), track.mock.calls, authMock.updateUser.mock.calls]).toEqual([null, [], []])
    })

    it('says so when it could not be deleted, and is signed out all the same', async () => {
      invoke.mockResolvedValue({ data: null, error: new Error('down') })
      arrive()
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
      expect(await screen.findByText(/could not be deleted/)).toBeInTheDocument()
      expect(authMock.signOut).toHaveBeenCalled()
    })

    it('does not go on when the answer cannot be saved', async () => {
      authMock.updateUser.mockResolvedValue({ error: new Error('down') })
      arrive('&agreed=1')
      expect(await screen.findByText('down')).toBeInTheDocument()
      expect([getUserAddress(), track.mock.calls]).toEqual([null, []])
    })

    it('is not asked again after agreeing on the way to Google, or on an earlier day', async () => {
      arrive('&agreed=1')
      expect(await screen.findByText('Representative destination')).toBeInTheDocument()
      expect(authMock.updateUser).toHaveBeenCalledOnce()
      cleanup(); authMock.updateUser.mockClear()
      arrive('', session('2026-12-20T10:00:00Z'))
      expect(await screen.findByText('Representative destination')).toBeInTheDocument()
      expect(authMock.updateUser).not.toHaveBeenCalled()
    })

    it('is asked again after a closed tab or a reload, when the code is used up', async () => {
      authMock.exchangeCodeForSession.mockResolvedValue({ error: new Error('code verifier missing') })
      authMock.getSession.mockResolvedValue({ data: { session: session() }, error: null })
      renderAt('/auth/callback?code=c&next=%2Fbriefings')
      expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument()
      expect(screen.queryByText('Briefings destination')).toBeNull()
    })
  })
})
