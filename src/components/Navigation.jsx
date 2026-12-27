import { useState, useEffect, useRef } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import PlatformNav from './PlatformNav'
import { useAuth } from '../context/AuthContext'
import { BRAND } from '../config/brand'
import { DEFAULT_SIGNED_IN_PATH, GUEST_LOOKUP_PATH } from '../config/access'
import { CTA_LABEL, lookupHref } from '../config/cta'
import { useNavSheet } from '../utils/useNavSheet'
import { usePlatform } from '../utils/usePlatform'
import '../styles/Navigation.css'

// The website's own links, for a visitor without an account. Signed-in readers
// have the platform's menu instead (src/config/platform.js). The server draws
// the same row (chrome in api/_lib/renderPage.js).
export const NAV_LINKS = [
  { to: '/members', label: 'Members' },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/government', label: 'The government' },
  { to: '/ask-your-ai', label: 'Ask your AI' },
  { to: '/developers', label: 'For developers' },
]

const isAuthPath = (pathname) => /^\/auth(?:\/|$)/i.test(pathname)
// The sign-in page itself ('/auth' or '/auth/'), not /auth/callback or /auth/reset.
const isAuthPage = (pathname) => /^\/auth\/?$/i.test(pathname)

// Where the reader was headed, when they are already on /auth.
function authNext(location) {
  return isAuthPage(location.pathname) ? new URLSearchParams(location.search).get('next') : null
}

// Already on /auth: keep its ?next= instead of dropping or replacing it.
// Anywhere else: return to the current page.
function signInHref(location) {
  if (isAuthPath(location.pathname)) {
    const next = authNext(location)
    return next ? `/auth?next=${encodeURIComponent(next)}` : '/auth'
  }
  return `/auth?next=${encodeURIComponent(`${location.pathname}${location.search}${location.hash || ''}`)}`
}

// The lookup, from every page. On /auth, a reader sent on from the lookup goes
// back to it exactly as they left it (a study invitation is in its address).
function ctaHref(location) {
  const next = authNext(location)
  return next?.split('?')[0] === GUEST_LOOKUP_PATH ? next : lookupHref(location.search)
}

function Masthead() {
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)
  const { user } = useAuth()
  const burgerRef = useRef(null)
  // Clear over the sky at the top of a page, white once the reader moves
  // (broadsheet.css); on a page without a sky header it changes nothing.
  const [scrolled, setScrolled] = useState(false)

  // Any move closes it: another page, the same link again, or Back to
  // another spot on this page.
  useEffect(() => {
    setMenuOpen(false)
  }, [location])

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useNavSheet(menuOpen, setMenuOpen, { button: burgerRef, root: '.bw-masthead', first: '#site-nav a', wide: '(min-width: 1100px)' })

  const cta = { to: ctaHref(location), label: CTA_LABEL }

  // Also for a signed-in reader, on the landing page and while signing in: the
  // website never shows an account (src/utils/usePlatform.js).
  const signInLink = (className) => (
    <Link to={user ? DEFAULT_SIGNED_IN_PATH : signInHref(location)} className={className} rel="nofollow">Sign in</Link>
  )

  return (
    <div className={`bw bw-masthead ${scrolled ? 'is-scrolled' : ''}`}>
      <div className="topbar-wrap">
        <div className="topbar">
          <Link className="brand" to="/" aria-label={`${BRAND.name} home`}>
            <span className="brand-mark"><img src="/capitol-logo.svg" alt="" /></span>
            <span className="brand-name">{BRAND.name}</span>
          </Link>

          <nav id="site-nav" className={`topnav ${menuOpen ? 'open-mobile' : ''}`} aria-label="Main" onClick={(e) => { if (e.target.closest('a')) setMenuOpen(false) }}>
            {NAV_LINKS.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                className={({ isActive }) => (isActive ? 'active' : undefined)}
              >
                {link.label}
              </NavLink>
            ))}
            <div className="topnav-foot">
              {signInLink('topnav-account-mobile')}
              <Link className="btn-primary topnav-cta-mobile" to={cta.to}>{cta.label}</Link>
            </div>
          </nav>

          <div className="topbar-right">
            {signInLink('nav-account')}
            <Link className="btn-primary btn-sm nav-cta" to={cta.to}>{cta.label}</Link>
            <button
              ref={burgerRef}
              className="nav-burger"
              onClick={() => setMenuOpen((o) => !o)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="site-nav"
            >
              {menuOpen ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 8h16M4 16h16" /></svg>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function Navigation() {
  return usePlatform() ? <PlatformNav /> : <Masthead />
}
