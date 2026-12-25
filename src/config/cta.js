import { DEFAULT_SIGNED_IN_PATH, GUEST_LOOKUP_PATH } from './access.js'

// The site's one primary action. Same words on every page and in every state
// (nav, hero, closing band, footer), so it never changes after the page loads.
export const CTA_LABEL = 'Find my reps'

export const REPRESENTATIVES_SIGNUP_HREF = `/auth?mode=signup&next=${encodeURIComponent(DEFAULT_SIGNED_IN_PATH)}`

// `zip`: a ZIP is waiting in this browser (services/lookupZip.js), so the
// lookup page should use it instead of asking again. It is never in the URL.
export function lookupHref(user, search, { zip = false } = {}) {
  const params = new URLSearchParams()
  if (zip) params.set('resume', 'zip')
  if (new URLSearchParams(search).get('from') === 'pilot-update') params.set('from', 'pilot-update')
  const next = GUEST_LOOKUP_PATH + (params.size ? `?${params}` : '')
  return user ? next : '/auth?mode=signup&next=' + encodeURIComponent(next)
}
