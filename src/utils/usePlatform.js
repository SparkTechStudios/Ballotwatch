import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

// supabase-js keeps the session under `sb-<project>-auth-token`.
function sessionIsStored() {
  try {
    return Object.keys(window.localStorage).some((key) => /^sb-.+-auth-token$/.test(key))
  } catch {
    return false
  }
}

/**
 * True where the reader is on the platform: signed in, on any page but the
 * landing page (which never shows signed-in state) and the sign-in pages. The
 * session takes a moment to read, so a stored one counts until it is known;
 * otherwise every page would open with the landing page's menu and jump.
 */
export function usePlatform() {
  const { user, loading } = useAuth()
  const { pathname } = useLocation()
  if (pathname === '/' || /^\/auth(?:\/|$)/i.test(pathname)) return false
  return user ? true : Boolean(loading) && sessionIsStored()
}
