import { measure } from '../utils/measure'
import { easternDay } from './lookupPilot'

// BallotWatch's main number is how many people come back in a later week to look
// up who represents them. This browser remembers only the week of its last
// lookup, and an event says only which of the three this one was.
const LOOKUP_WEEK_KEY = 'bw-lookup-week'
const WEEK = 7 * 24 * 60 * 60 * 1000
const A_MONDAY = Date.UTC(2026, 0, 5)

/**
 * One finished lookup. `by`: 'zip', 'address' or 'saved'.
 * `found`: 'house', 'delegate', 'senate', or null when nobody matched.
 */
export function countLookup(by, found) {
  if (!found) return measure('lookup_no_match', { by })
  const week = String(Math.floor((easternDay() - A_MONDAY) / WEEK))
  let last = null
  try {
    last = localStorage.getItem(LOOKUP_WEEK_KEY)
    localStorage.setItem(LOOKUP_WEEK_KEY, week)
  } catch {
    // Without storage every lookup looks like the first.
  }
  if (last === null) measure('lookup_first', { by, found })
  else if (last === week) measure('lookup_again', { by, found })
  else measure('lookup_returned', { by, found })
}

export function countLookupError(by) {
  measure('lookup_error', { by })
}
