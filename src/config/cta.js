import { DEFAULT_SIGNED_IN_PATH, GUEST_LOOKUP_PATH } from './access.js'

// The site's one primary action. Same words on every page and in every state
// (nav, hero, closing band, footer), so it never changes after the page loads.
export const CTA_LABEL = 'Find my reps'

// Sign up, then My Representatives. `kept` is the key to the address waiting in
// this browser (services/userService.js holdAddress); it says nothing about it.
export const representativesSignupHref = (kept) =>
  `/auth?mode=signup&next=${encodeURIComponent(`${DEFAULT_SIGNED_IN_PATH}?kept=${kept}`)}`
export const keptKey = (nextPath) => new URLSearchParams(String(nextPath).split('?')[1]).get('kept')

// Straight to the lookup, signed in or not (founder, 2026-12-25).
// `zip`: a ZIP is waiting in this browser (services/lookupZip.js), so the
// lookup page should use it instead of asking again. It is never in the URL.
export function lookupHref(search, { zip = false } = {}) {
  const params = new URLSearchParams()
  if (zip) params.set('resume', 'zip')
  if (new URLSearchParams(search).get('from') === 'pilot-update') params.set('from', 'pilot-update')
  return GUEST_LOOKUP_PATH + (params.size ? `?${params}` : '')
}
