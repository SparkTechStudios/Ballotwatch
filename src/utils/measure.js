import { pageview, track } from '@vercel/analytics'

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

// Vercel's script sends the whole address of a page with everything it counts.
// A sign-in address carries a one-time code and where the reader was headed, so
// only the labels a link gives its own source are sent: ?ref= and ?utm_source=.
export function trimAddress(event) {
  const url = new URL(event.url)
  for (const name of [...url.searchParams.keys()]) {
    if (!/^(ref|utm_[a-z]+)$/.test(name)) url.searchParams.delete(name)
  }
  url.hash = ''
  return { ...event, url: url.href }
}

// For a page that passes readers on, and counts itself when one has to stay.
export function countPage(path) {
  try {
    pageview({ route: path, path })
  } catch {
    // As above.
  }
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
const sameMinute = (made, now) => Date.parse(now) - Date.parse(made) < 60_000

// Creating an account by email. An address that already has one gets an answer
// without identities, and one that was never confirmed gets its old date.
export function countSignUp(user) {
  if (!user?.identities?.length) return
  if (sameMinute(user.created_at, user.last_sign_in_at || user.confirmation_sent_at)) measure('signed_up', { method: 'email' })
}

// A finished sign-in. Google makes the account on the way, so the first one with
// Google is a sign-up. An email account was counted when it was created.
export function countSignIn(session) {
  const google = Boolean(session?.provider_token)
  const { created_at: made, last_sign_in_at: now } = session?.user || {}
  if (google && sameMinute(made, now)) measure('signed_up', { method: 'google' })
  else measure('signed_in', { method: google ? 'google' : 'email' })
}
