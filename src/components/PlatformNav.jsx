import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import AccountSheet from './AccountSheet'
import { useAuth } from '../context/AuthContext'
import { BRAND } from '../config/brand'
import { DEFAULT_SIGNED_IN_PATH } from '../config/access'
import { PLATFORM_GROUPS, PLATFORM_MAIN, isHere } from '../config/platform'
import { initialsOf } from '../utils/initialsOf'
import { useNavSheet } from '../utils/useNavSheet'
import { useSignOut } from '../utils/useSignOut'
import '../styles/Platform.css'

// Lucide outlines, drawn here because the site has no icon package.
const ICONS = {
  reps: <><circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" /></>,
  members: <><path d="M18 21a8 8 0 0 0-16 0" /><circle cx="10" cy="8" r="5" /><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" /></>,
  bills: <><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" /><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M8 13h8M8 17h8" /></>,
  week: <><path d="M8 2v4M16 2v4" /><rect width="18" height="18" x="3" y="4" rx="2" /><path d="M3 10h18" /></>,
  ask: <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />,
}

function MenuLink({ link, icon = false, short = false }) {
  const { pathname } = useLocation()
  const here = isHere(link, pathname)
  return (
    <Link to={link.to} className={here ? 'is-here' : undefined} aria-current={here}>
      {icon && (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[link.icon]}</svg>
      )}
      <span>{(short && link.tab) || link.label}</span>
    </Link>
  )
}

function Brand() {
  return (
    <Link className="brand" to={DEFAULT_SIGNED_IN_PATH} aria-label={`${BRAND.name}, my reps`}>
      <span className="brand-mark"><img src="/capitol-logo.svg" alt="" /></span>
      <span className="brand-name">{BRAND.name}</span>
    </Link>
  )
}

/**
 * What stands around every page of a signed-in reader. No bar across the top
 * and no footer: those are the website's (founder, December 27, 2026). The
 * whole menu stands at the left of a wide window. On a tablet the five main
 * pages are a rail there, on a phone they are tabs at the bottom, and the menu
 * button opens the rest as a sheet. The profile picture is at the top right.
 * The entries are in src/config/platform.js.
 */
export default function PlatformNav() {
  const { user } = useAuth()
  const location = useLocation()
  const signOut = useSignOut()
  const [open, setOpen] = useState(false)
  // Open: how far down the window the corner with the picture ends, because the panel hangs under it. (The picture itself grows under the mouse.)
  const [accountUnder, setAccountUnder] = useState(null)
  const button = useRef(null)
  const closeAccount = useCallback(() => setAccountUnder(null), [])

  // Any move closes them, also to another spot on the same page.
  useEffect(() => {
    setOpen(false)
    setAccountUnder(null)
  }, [location])

  useNavSheet(open, setOpen, { button, root: '.platform-nav', first: '.platform-menu a', wide: '(min-width: 1100px)' })

  return (
    <div className="bw platform-nav">
      <div className="platform-rail">
        <Brand />
        <nav className="platform-tabs" aria-label="Main pages">
          {PLATFORM_MAIN.map((link) => <MenuLink key={link.to} link={link} icon short />)}
        </nav>
      </div>

      <div className="platform-corner">
        <button
          ref={button}
          type="button"
          className="platform-burger"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
          aria-controls="platform-menu"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d={open ? 'M6 6l12 12M18 6L6 18' : 'M4 8h16M4 16h16'} /></svg>
          <span>Menu</span>
        </button>
        {/* A stored session may be over. Its place is kept, and the picture comes with the reader. */}
        {user ? (
          <button type="button" className="platform-avatar" aria-label="Your account" aria-haspopup="dialog" aria-expanded={accountUnder !== null} onClick={(e) => { setOpen(false); setAccountUnder(e.currentTarget.parentElement.getBoundingClientRect().bottom) }}>
            <span aria-hidden="true">{initialsOf(user)}</span>
          </button>
        ) : <span className="platform-avatar is-waiting" aria-hidden="true" />}
      </div>

      {/* Closed with the click, not only after the move: the new page has to be free to take the focus. */}
      <div className={`platform-side ${open ? 'is-open' : ''}`} id="platform-menu" onClick={(e) => { if (e.target.closest('a')) setOpen(false) }}>
        <Brand />
        <nav className="platform-menu" aria-label="Main">
          <ul className="platform-main">
            {PLATFORM_MAIN.map((link) => <li key={link.to}><MenuLink link={link} icon /></li>)}
          </ul>
          {PLATFORM_GROUPS.map((group) => (
            <div className="platform-group" key={group.title}>
              <h2 id={`menu-${group.title}`}>{group.title}</h2>
              <ul aria-labelledby={`menu-${group.title}`}>
                {group.links.map((link) => <li key={link.to}><MenuLink link={link} /></li>)}
              </ul>
            </div>
          ))}
        </nav>
        <p className="platform-studio"><img className="studio-mark" src="/sparktech-studios.svg" width="26" height="26" alt="" /> SparkTech Studios</p>
      </div>

      {accountUnder !== null && user && <AccountSheet user={user} under={accountUnder} onClose={closeAccount} onSignOut={signOut} />}
    </div>
  )
}
