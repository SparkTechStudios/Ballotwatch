import { useEffect, useState } from 'react'
import { matchRoutes, useLocation } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { useAuth } from '../context/AuthContext'
import { isGatedPath } from '../config/access'
import { countRealVisit, trimAddress } from '../utils/measure'
import { pageKind } from '../utils/pageKind'
import { storedUser } from '../utils/storedSession'
import { isLeaving } from '../utils/usePlatform'

// Some pages send a reader on: to sign in when signed out, or to where they were
// headed when signed in. Those count only for a reader who stays. The two
// developer pages check for an account themselves (ApiKeyManager.jsx and
// UsageDashboard.jsx), and AuthCallback.jsx says so when it had to stop.
export const ACCOUNT_PAGES = ['/developers/keys', '/developers/usage']

function staysHere(location, user, loading) {
  const { pathname, state } = location
  // Matched the way <Routes> does: any case, a trailing slash, encoded letters.
  const at = (...paths) => Boolean(matchRoutes(paths.map((path) => ({ path })), pathname))
  if (at('/auth/callback')) return Boolean(state?.stopped)
  // The landing page sends a signed-in reader on to the platform (Home.jsx), but not one who is just signing out.
  if (at('/')) return isLeaving(location, user) || (!user && !(loading && storedUser()))
  if (at('/auth')) return !loading && !user
  if (isGatedPath(pathname) || at(...ACCOUNT_PAGES)) return Boolean(user)
  return true
}

export default function Measurement() {
  const location = useLocation()
  const { pathname } = location
  const { user, loading } = useAuth()
  const [page, setPage] = useState(null)
  const stays = staysHere(location, user, loading)

  useEffect(countRealVisit, [])

  useEffect(() => {
    if (!stays) return undefined
    const settled = setTimeout(() => {
      // An address that does not exist has been replaced in the address bar by
      // now, drawn or not. URL() writes accents and spaces the way the browser does.
      if (new URL(pathname, window.location.origin).pathname === window.location.pathname) setPage(pathname)
    })
    return () => clearTimeout(settled)
  }, [pathname, stays])

  // Vercel gives every build its own addresses for the script and the counts.
  // Without them (local builds) the package uses its standard ones.
  return <Analytics route={page && pageKind(page)} path={page} beforeSend={trimAddress} configString={import.meta.env.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG} />
}
