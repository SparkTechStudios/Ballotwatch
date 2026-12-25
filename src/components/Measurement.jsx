import { useEffect, useState } from 'react'
import { matchRoutes, useLocation } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { useAuth } from '../context/AuthContext'
import { isGatedPath } from '../config/access'
import { countRealVisit, trimAddress } from '../utils/measure'

// Pages that exist once per member, bill or vote. Vercel gets this pattern next
// to the page's own address, so thousands of pages can be read as a few kinds.
// Two chamber pages are listed only so /chamber/:congress does not take them.
// test/components/Measurement.test.jsx compares the list with src/App.jsx.
const KINDS = [
  '/politician/:bioguideId',
  '/politician/:bioguideId/record',
  '/bill/:congress/:billType/:number',
  '/vote/:congress/:chamber/:session/:roll',
  '/incoming-congress/:slug',
  '/committee/:code',
  '/methodology/:slug',
  '/blog/:slug',
  '/ai-congress/:sessionId',
  '/chamber/house',
  '/chamber/methodology',
  '/chamber/moment/:momentSlug',
  '/chamber/desk/:deskId',
  '/chamber/:congress',
  '/chamber/:congress/house',
  '/chamber/:congress/desk/:deskId',
].map((path) => ({ path }))

export function pageKind(pathname) {
  const match = matchRoutes(KINDS, pathname)
  return match ? match[0].route.path.replace(/:(\w+)/g, '[$1]') : pathname
}

// Some pages send a reader on: to sign in when signed out, or to where they were
// headed when signed in. Those count only for a reader who stays. The two
// developer pages check for an account themselves (ApiKeyManager.jsx and
// UsageDashboard.jsx), and /auth/callback counts itself when it has to stop.
export const ACCOUNT_PAGES = ['/developers/keys', '/developers/usage']

function staysHere(pathname, user, loading) {
  // Matched the way <Routes> does: any case, a trailing slash, encoded letters.
  const at = (...paths) => Boolean(matchRoutes(paths.map((path) => ({ path })), pathname))
  if (at('/auth/callback')) return false
  if (at('/auth')) return !loading && !user
  if (isGatedPath(pathname) || at(...ACCOUNT_PAGES)) return Boolean(user)
  return true
}

export default function Measurement() {
  const { pathname } = useLocation()
  const { user, loading } = useAuth()
  const [page, setPage] = useState(null)
  const stays = staysHere(pathname, user, loading)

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
