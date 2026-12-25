import { track } from '@vercel/analytics'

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

// A sign-in that was finished here. The account is new when its email was
// confirmed within the last hour.
export function countSignIn(user) {
  const method = user?.app_metadata?.provider === 'google' ? 'google' : 'email'
  const age = Date.now() - Date.parse(user?.confirmed_at || user?.email_confirmed_at)
  if (age < 60 * 60 * 1000) measure('signed_up', { method })
  else measure('signed_in', { method })
}
