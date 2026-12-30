import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BRAND } from '../config/brand'
import { PLATFORM_ABOUT } from '../config/platform'
import { getHouseRepForDistrict, getSenatorsForState } from '../services/district'
import { getSeat, getUserAddress, USER_DATA_SAVED } from '../services/userService'
import { initialsOf, nameOf } from '../utils/initialsOf'
import { toStateName } from '../utils/states'
import { quietAround } from '../utils/useNavSheet'
import { useSeatedCongress } from '../utils/useSeatedCongress'
import { readingName } from '../../shared/memberNames.js'
import { memberPath } from '../../shared/memberSlug.js'
import { recordSeatTitle, seatPlace } from '../../shared/memberRecord.js'

const STORAGE_KEY = 'bw-theme'

function currentTheme() {
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

// Whoever holds the seats of the saved address now, from the list of members:
// null while that is read, and nobody when it cannot be read or no seat is known.
function useWhoSpeaksFor(seat) {
  const [found, setFound] = useState({ key: '', people: [] })
  const key = seat ? `${seat.congress} ${seat.state} ${seat.district}` : ''
  useEffect(() => {
    if (!key) return undefined
    let ended = false
    Promise.all([getHouseRepForDistrict(seat.state, seat.district), getSenatorsForState(seat.state)])
      .then(([member, senators]) => [member, ...senators].filter(Boolean), () => [])
      .then((people) => { if (!ended) setFound({ key, people }) })
    return () => { ended = true }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!key) return []
  return found.key === key ? found.people : null
}

/**
 * Who the reader is and everything about their account: a panel under the
 * profile picture, and on a phone a sheet from the bottom. Never a page of its
 * own. Every option here does something: how the site looks (light is the
 * default, dark is a choice made here, and the script in index.html applies it
 * before paint), the saved address, the API keys and signing out. Below them
 * is what the website has in its footer, which the platform does not show.
 */
function AccountSheet({ user, under, onClose, onSignOut }) {
  const [theme, setTheme] = useState(currentTheme)
  const [, readAgain] = useState(0)
  const sheetRef = useRef(null)
  const scrim = useRef(null)
  const name = nameOf(user)
  const address = getUserAddress(user.id)
  const people = useWhoSpeaksFor(getSeat(useSeatedCongress(), user.id))

  useEffect(() => {
    const previous = document.activeElement
    const wake = quietAround(scrim.current)
    sheetRef.current.focus()
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    document.body.classList.add('nav-sheet-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('nav-sheet-open')
      wake()
      // The page stays where it is, also when the picture has scrolled away with it.
      previous?.focus?.({ preventScroll: true })
    }
  }, [onClose])

  // A lookup can finish while this is open, and another tab can change the address.
  useEffect(() => {
    const changed = () => readAgain((times) => times + 1)
    for (const event of ['storage', USER_DATA_SAVED]) window.addEventListener(event, changed)
    return () => { for (const event of ['storage', USER_DATA_SAVED]) window.removeEventListener(event, changed) }
  }, [])

  const choose = (next) => {
    document.documentElement.setAttribute('data-theme', next)
    try { localStorage.setItem(STORAGE_KEY, next) } catch { /* storage unavailable */ }
    setTheme(next)
  }

  return (
    <div className="sheet-scrim account-scrim" style={{ '--under': `${under}px` }} ref={scrim} onClick={onClose}>
      {/* A link closes it, also one to the page the reader is on. */}
      <div
        className="sheet account-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Your account"
        tabIndex={-1}
        ref={sheetRef}
        onClick={(e) => { e.stopPropagation(); if (e.target.closest('a')) onClose() }}
      >
        <div className="account-who">
          <span className="platform-avatar" aria-hidden="true"><span>{initialsOf(user)}</span></span>
          <div>
            <h2 className="sheet-title">{name || user.email}</h2>
            {name && <p className="sheet-line">{user.email}</p>}
          </div>
          <button type="button" className="btn-icon account-close" aria-label="Close" onClick={onClose}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>

        <section className="account-part">
          <h3>Your representatives</h3>
          {!people && <span className="skeleton account-waiting" role="status" aria-label="Reading who represents you" />}
          {people?.map((person) => (
            <Link className="account-row" key={person.bioguideId} to={memberPath(person.bioguideId, readingName(person.name))}>
              {readingName(person.name)} <span>{recordSeatTitle(person)}, {seatPlace({ ...person, state: toStateName(person.state) })}</span>
            </Link>
          ))}
          {address?.state ? (
            // To the form, and no lookup of the address that is there now (MyPolitician.jsx).
            <Link className="account-row" to="/my-representative#address">Change address <span>{[address.city, address.state].filter(Boolean).join(', ')}</span></Link>
          ) : (
            <Link className="account-row" to="/my-representative">Add your address</Link>
          )}
        </section>

        <section className="account-part">
          <h3>Settings</h3>
          <div className="account-row account-appearance">
            <span className="sheet-label" id="appearance-label">Appearance</span>
            <div className="sheet-segment" role="group" aria-labelledby="appearance-label">
              {['light', 'dark'].map((value) => (
                <button
                  key={value}
                  type="button"
                  className="btn-toggle theme-choice"
                  aria-pressed={theme === value}
                  onClick={() => choose(value)}
                >
                  {value === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
          </div>
          <Link className="account-row" to="/developers/keys">API keys</Link>
          <Link className="account-row" to="/developers/usage">API usage</Link>
          <button type="button" className="account-row" onClick={onSignOut}>Sign out</button>
        </section>

        <section className="account-part">
          <h3>Help and about</h3>
          <ul className="account-about">
            {PLATFORM_ABOUT.map(({ to, href, label, external }) => (
              <li key={label}>
                {to ? <Link to={to}>{label}</Link> : <a href={href} {...(external && { target: '_blank', rel: 'noopener noreferrer' })}>{label}</a>}
              </li>
            ))}
          </ul>
        </section>

        <p className="account-studio">
          <img className="studio-mark" src="/sparktech-studios.svg" width="30" height="30" alt="" />
          <span>&copy; {new Date().getFullYear()} SparkTech Studios. {BRAND.name} is not affiliated with the U.S. Congress.</span>
        </p>
      </div>
    </div>
  )
}

export default AccountSheet
