import { matchRoutes, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { storedUser } from './storedSession'

/** The sign-in pages, matched the way <Routes> does it: any case, a trailing slash, encoded letters. */
export const isSigningIn = (pathname) => Boolean(matchRoutes([{ path: '/auth/*' }], pathname))

/**
 * True where the reader is on the platform: signed in, on any page but the
 * landing page and the sign-in pages, which never show signed-in state. Outside
 * the platform nothing of an account is shown, so this is the one question to
 * ask about it. The session takes a moment to read. A stored one counts until
 * then, so that a page does not open with the website's menu and jump; whose it
 * is (`user`) is only said once it is known.
 */
export function usePlatform() {
  const { user, loading } = useAuth()
  const { pathname } = useLocation()
  if (pathname === '/' || isSigningIn(pathname)) return false
  return user ? true : Boolean(loading && storedUser())
}
