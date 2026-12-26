import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'

// The session gate: `loading` ends as soon as the session resolves (never on
// the profile fetch), a failed getSession signs the reader out instead of
// hanging, an 8s timeout covers a getSession that never settles, and sign-out
// falls back to a local sign-out when the network call fails.

const sb = vi.hoisted(() => ({
  getSession: null,
  signOut: null,
  signUp: null,
  signInWithOAuth: null,
  resetPasswordForEmail: null,
  updateUser: null,
  profile: null,
  listener: null,
}))

vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: (...a) => sb.getSession(...a),
      onAuthStateChange: (cb) => {
        sb.listener = cb
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
      signOut: (...a) => sb.signOut(...a),
      signUp: (...a) => sb.signUp(...a),
      signInWithOAuth: (...a) => sb.signInWithOAuth(...a),
      resetPasswordForEmail: (...a) => sb.resetPasswordForEmail(...a),
      updateUser: (...a) => sb.updateUser(...a),
    },
    from: () => ({ select: () => ({ eq: (_col, id) => ({
      single: () => (typeof sb.profile === 'function' ? sb.profile(id) : sb.profile),
    }) }) }),
  },
}))

import { AuthProvider, useAuth } from '../../src/context/AuthContext'

let api
function Probe() {
  api = useAuth()
  return <output data-testid="state">{api.loading ? 'loading' : api.user ? `user:${api.user.id}` : 'signed-out'}</output>
}
const renderProvider = () => render(<AuthProvider><Probe /></AuthProvider>)

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sb.getSession = vi.fn()
  sb.signOut = vi.fn()
  sb.signUp = vi.fn().mockResolvedValue({ data: {}, error: null })
  sb.resetPasswordForEmail = vi.fn().mockResolvedValue({ data: {}, error: null })
  sb.updateUser = vi.fn().mockResolvedValue({ data: {}, error: null })
  sb.profile = new Promise(() => {})   // the profile never arrives
  sb.listener = null
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('AuthProvider', () => {
  // Value: protects=an account that Google made being of use only to somebody who agreed to the terms;
  //   fails_when=closing the tab instead of agreeing leaves the reader signed in; why_new=Google makes the account first; seam=the Supabase client
  it('takes a Google account for signed in only once its owner has agreed to the terms', async () => {
    const google = (user_metadata) => ({ user: { id: 'g1', app_metadata: { provider: 'google' }, user_metadata } })
    sb.getSession.mockResolvedValue({ data: { session: google({}) } })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('signed-out'))
    expect(api.session).toBeNull()
    act(() => sb.listener('TOKEN_REFRESHED', google({})))
    expect(screen.getByTestId('state').textContent).toBe('signed-out')
    act(() => sb.listener('USER_UPDATED', google({ agreed_to_terms: '2026-12-26T10:00:00Z' })))
    expect(screen.getByTestId('state').textContent).toBe('user:g1')
  })

  it('stops loading once the session resolves, without waiting for the profile', async () => {
    sb.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'))
  })

  it('treats a failed getSession as signed out', async () => {
    sb.getSession.mockRejectedValue(new Error('offline'))
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('signed-out'))
  })

  it('stops loading after 8 seconds when getSession never settles', async () => {
    vi.useFakeTimers()
    sb.getSession.mockReturnValue(new Promise(() => {}))
    renderProvider()
    expect(screen.getByTestId('state').textContent).toBe('loading')
    await act(async () => { vi.advanceTimersByTime(8000) })
    expect(screen.getByTestId('state').textContent).toBe('signed-out')
  })

  it('signs this device out locally when the network sign-out fails', async () => {
    sb.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    sb.signOut.mockResolvedValueOnce({ error: { message: 'network' } }).mockResolvedValueOnce({ error: null })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'))
    let result
    await act(async () => { result = await api.signOut() })
    expect(sb.signOut).toHaveBeenNthCalledWith(2, { scope: 'local' })
    expect(result.error).toEqual({ message: 'network' })
    expect(screen.getByTestId('state').textContent).toBe('signed-out')
  })

  it('drops a profile fetch that resolves after the reader signed out', async () => {
    let resolveProfile
    sb.profile = () => new Promise((resolve) => { resolveProfile = resolve })
    sb.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'))
    await waitFor(() => expect(resolveProfile).toBeTypeOf('function'))
    act(() => { sb.listener('SIGNED_OUT', null) })
    expect(screen.getByTestId('state').textContent).toBe('signed-out')
    await act(async () => { resolveProfile({ data: { id: 'u1', subscription_status: 'active' }, error: null }) })
    expect(api.profile).toBeNull()
  })

  it('does not fetch the profile again for the INITIAL_SESSION event', async () => {
    const fetched = vi.fn(() => new Promise(() => {}))
    sb.profile = fetched
    sb.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'))
    act(() => { sb.listener('INITIAL_SESSION', { user: { id: 'u1' } }) })
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it('clears the stored session by hand when both sign-out calls fail', async () => {
    window.localStorage.setItem('sb-proj-auth-token', '{"access_token":"t"}')
    window.localStorage.setItem('bw-theme', 'dark')
    sb.getSession.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
    sb.signOut.mockResolvedValueOnce({ error: { message: 'network' } })
      .mockRejectedValueOnce(new Error('storage locked'))
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('user:u1'))
    await act(async () => { await api.signOut() })
    expect(window.localStorage.getItem('sb-proj-auth-token')).toBeNull()
    expect(window.localStorage.getItem('bw-theme')).toBe('dark')
    expect(screen.getByTestId('state').textContent).toBe('signed-out')
    window.localStorage.removeItem('bw-theme')
  })

  it('sends the email confirmation link through /auth/callback with a safe ?next=', async () => {
    sb.getSession.mockResolvedValue({ data: { session: null } })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('signed-out'))
    await act(async () => { await api.signUp('a@b.co', 'secret1', '/bills') })
    expect(sb.signUp).toHaveBeenCalledWith({
      email: 'a@b.co',
      password: 'secret1',
      options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/bills')}` },
    })
    await act(async () => { await api.signUp('a@b.co', 'secret1', '//evil.example') })
    expect(sb.signUp.mock.calls[1][0].options.emailRedirectTo).toBe(`${window.location.origin}/auth/callback?next=${encodeURIComponent('/my-representative')}`)
  })

  // Generated by /ship test coverage audit (2026-11-15).
  // Value: protects=the reset email's link goes through /auth/callback to
  //   /auth/reset, and a refused request or password change reaches the caller
  //   as { error };
  //   fails_when=redirectTo points anywhere but the callback with
  //   next=/auth/reset, or the Supabase error is swallowed;
  //   why_new=Auth.test.jsx and ResetPassword.test.jsx mock useAuth, so the
  //   provider's resetPassword and updatePassword never run in a test;
  //   seam=none;
  //   no_claim=Supabase allow-listing the redirect URL or sending mail (client mocked)
  it('sends the reset link through /auth/callback to /auth/reset and passes errors back', async () => {
    sb.getSession.mockResolvedValue({ data: { session: null } })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('signed-out'))

    let sent
    await act(async () => { sent = await api.resetPassword('a@b.co') })
    expect(sb.resetPasswordForEmail).toHaveBeenCalledWith('a@b.co', {
      redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/auth/reset')}`,
    })
    expect(sent.error).toBeNull()

    sb.updateUser.mockResolvedValue({ data: null, error: { message: 'Auth session missing!' } })
    let saved
    await act(async () => { saved = await api.updatePassword('better-secret') })
    expect(sb.updateUser).toHaveBeenCalledWith({ password: 'better-secret' })
    expect(saved.error).toEqual({ message: 'Auth session missing!' })
  })

  it('tells the page Google returns to whether the terms were agreed to on the way out', async () => {
    sb.getSession.mockResolvedValue({ data: { session: null } })
    sb.signInWithOAuth = vi.fn().mockResolvedValue({ data: {}, error: null })
    renderProvider()
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('signed-out'))
    await api.signInWithGoogle('/map')
    await api.signInWithGoogle('/map', { agreed: true })
    expect(sb.signInWithOAuth.mock.calls.map(([o]) => o.options.redirectTo.split('/auth/callback')[1])).toEqual(['?next=%2Fmap', '?next=%2Fmap&agreed=1'])
  })
})
