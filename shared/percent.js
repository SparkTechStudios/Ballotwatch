/**
 * A share as a whole number. 100 is only for all of them and 0 only for none:
 * 578 of 579 is 99, so that no page says "100%" next to an exception.
 */
export function wholePercent(part, whole) {
  if (!(whole > 0)) return null
  if (part >= whole) return 100
  return part > 0 ? Math.min(99, Math.max(1, Math.round((part / whole) * 100))) : 0
}

/** The same in words, for a page: "under 1%", "over 99%". */
export function sharePhrase(part, whole) {
  if (!(whole > 0)) return '0%'
  const share = part / whole
  if (part > 0 && share < 0.005) return 'under 1%'
  if (part < whole && share >= 0.995) return 'over 99%'
  return `${Math.round(share * 100)}%`
}
