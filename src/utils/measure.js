import { track } from '@vercel/analytics'
import { keptKey } from '../config/cta'
import { countedPath, pageKind } from './pageKind'

// Everything BallotWatch counts besides page views goes through here. An event
// is a name and a few fixed labels: never an address, a ZIP code, a person's
// name or typed text. The privacy page lists every name and field, and
// test/components/FooterAndInfoPages.test.jsx compares the two, so always write
// the name out in the call.
export function measure(name, fields) {
  try {
    track(name, fields)
  } catch {
    // Counting must never break a page.
  }
}

// The labels a link uses to name its source: a site, a newsletter, a creator. A
// label is one word that starts with a letter. A sentence, an email address, and
// anything with a ZIP code or another long number in it, is dropped.
const LABELS = ['ref', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']
function sourceLabels(address) {
  const given = new URL(address).searchParams
  const kept = new URLSearchParams()
  for (const name of LABELS) {
    const value = given.get(name)
    if (value && /^(?!.*\d{5})[a-z][\w.-]{0,39}$/i.test(value)) kept.set(name, value)
  }
  return kept.toString()
}

// Read before any redirect: the labels this visit arrived with. And the site it
// came from, which Vercel's script takes from document.referrer, without the
// page or the search on that site.
let arrivedWith = ''
let cameFrom = ''
if (typeof window !== 'undefined') {
  arrivedWith = sourceLabels(window.location.href)
  try {
    const link = document.referrer && new URL(document.referrer)
    cameFrom = link && `${link.protocol}//${link.host}/`
    Object.defineProperty(document, 'referrer', { configurable: true, get: () => cameFrom })
  } catch {
    // This browser does not let a page change it. trimAddress() sees to the rest.
  }
}

// Vercel's script sends the whole address of a page with everything it counts.
// A sign-in address carries a one-time code and where the reader was headed, so
// only the labels go along. The first page counted gets the ones the visit
// arrived with, also when it is a page the reader was sent on to.
// (index.html keeps the address out of the request's own Referer header.)
// Of a lookup only the kind of page goes along, never which bill, vote or member
// the reader was looking at. Vercel's script gives an event's name in `payload`,
// which its types leave out.
export function trimAddress(event) {
  if (document.referrer !== cameFrom) return null // count nothing rather than send a search
  const url = new URL(event.url)
  const lookup = event.payload?.name?.startsWith('lookup_')
  url.pathname = lookup ? pageKind(url.pathname) : countedPath(url.pathname)
  url.hash = ''
  url.search = sourceLabels(event.url)
  if (event.type === 'pageview') {
    if (!url.search) url.search = arrivedWith
    arrivedWith = ''
  }
  return { ...event, url: url.href }
}

const SIGNS_OF_A_PERSON = ['pointermove', 'pointerdown', 'wheel', 'keydown']
const LISTEN = { capture: true, passive: true }

// Most page views come from automated browsers, which open a page and leave.
// The first real movement, tap, scroll or key press tells a person apart. Sent
// once each time the site loads.
export function countRealVisit() {
  const seen = (event) => {
    if (!event.isTrusted) return
    stop()
    measure('real_visit')
  }
  const stop = () => SIGNS_OF_A_PERSON.forEach((type) => window.removeEventListener(type, seen, LISTEN))
  SIGNS_OF_A_PERSON.forEach((type) => window.addEventListener(type, seen, LISTEN))
  return stop
}

// Both times come from the account server, so a wrong clock here changes nothing.
function justMade(user, now) {
  const age = Date.parse(now) - Date.parse(user.created_at)
  return age >= 0 && age < 60_000
}

// Where a sign-up was opened: after a lookup ("Find my reps"), to save the address
// it was for, or anywhere else. Only the first has the key to an address in `next`.
const openedFrom = (next) => (keptKey(next) ? 'lookup' : 'other')

// Somebody has the form that makes an account in front of them. Whoever stops
// there is one of these without a signed_up.
export function countSignUpOpened(next) {
  measure('signup_opened', { from: openedFrom(next) })
}

// Creating an account by email. An address that already has one gets an answer
// without identities, and one that was never confirmed gets its old date.
export function countSignUp(user, next) {
  if (user?.identities?.length && justMade(user, user.last_sign_in_at || user.confirmation_sent_at)) measure('signed_up', { method: 'email', from: openedFrom(next) })
}

// Google makes the account on the way, so the first sign-in with Google is a
// sign-up. The browser remembers which one it counted, so that signing out and
// in again right away is not a second.
const COUNTED_ACCOUNT_KEY = 'bw-counted-account'
function countedBefore(made) {
  try {
    if (localStorage.getItem(COUNTED_ACCOUNT_KEY) === made) return true
    localStorage.setItem(COUNTED_ACCOUNT_KEY, made)
  } catch {
    // Without storage the minute above has to do.
  }
  return false
}

// A finished sign-in. An email account was counted when it was created.
export function countSignIn(session, next) {
  if (!session) return
  const google = Boolean(session.provider_token)
  const user = session.user || {}
  if (google && justMade(user, user.last_sign_in_at) && !countedBefore(user.created_at)) measure('signed_up', { method: 'google', from: openedFrom(next) })
  else measure('signed_in', { method: google ? 'google' : 'email' })
}
