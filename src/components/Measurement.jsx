import { useEffect, useState } from 'react'
import { matchRoutes, useLocation } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { useAuth } from '../context/AuthContext'
import { isGatedPath } from '../config/access'
import { countRealVisit } from '../utils/measure'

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

export default function Measurement() {
  const { pathname } = useLocation()
  const { user } = useAuth()
  const [page, setPage] = useState(null)

  useEffect(countRealVisit, [])

  // Count the page a reader ends up on, not one that only sends them on: a page
  // that needs an account when signed out, or an address that does not exist.
  useEffect(() => {
    if (isGatedPath(pathname) && !user) return undefined
    const settled = setTimeout(() => {
      // A redirect has changed the address bar by now, drawn or not. URL() writes
      // accents and spaces the way the browser does.
      if (new URL(pathname, window.location.origin).pathname === window.location.pathname) setPage(pathname)
    })
    return () => clearTimeout(settled)
  }, [pathname, user])

  // Vercel gives every build its own addresses for the script and the counts.
  // Without them (local builds) the package uses its standard ones.
  return <Analytics route={page && pageKind(page)} path={page} configString={import.meta.env.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG} />
}
