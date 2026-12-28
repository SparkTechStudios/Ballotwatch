import { matchRoutes, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { storedUser } from './storedSession'

/** The sign-in pages, matched the way <Routes> does it: any case, a trailing slash, encoded letters. */
export const isSigningIn = (pathname) => Boolean(matchRoutes([{ path: '/auth/*' }], pathname))

// Signing out leads to the landing page while the session is still ending (useSignOut.js). The mark on that page names the
// session, so that somebody who has signed in again since and comes back to it goes on to the platform.
const sessionOf = (user) => user.last_sign_in_at || user.id
export const leavingState = (user) => (user ? { leaving: sessionOf(user) } : null)
export const isLeaving = ({ pathname, state }, user) => pathname === '/' && Boolean(user && state?.leaving === sessionOf(user))

/**
 * True where the reader is on the platform: signed in, on any page but the
 * sign-in pages. The landing page is for people who are not signed in, so
 * whoever is goes on from there (Home.jsx), except on the way out. Outside
 * the platform nothing of an account is shown, so this is the one question to
 * ask about it. The session takes a moment to read. A stored one counts until
 * then, so that a page does not open with the website's menu and jump; whose it
 * is (`user`) is only said once it is known.
 */
export function usePlatform() {
  const { user, loading } = useAuth()
  const { pathname, state } = useLocation()
  if (isSigningIn(pathname) || isLeaving({ pathname, state }, user)) return false
  return user ? true : Boolean(loading && storedUser())
}
