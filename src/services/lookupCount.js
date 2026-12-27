import { measure } from '../utils/measure'
import { sendLookupPilotEvent } from './lookupPilotTelemetry'

// BallotWatch's main number is how many people come back in a later week to look
// up who represents them. This browser remembers only the weeks of its last and
// its first lookup. An event says only which of the three this one was. Once a
// week rep_lookup also says how many weeks ago the first one was, from the
// collector page, so it carries no page address. Weeks start on Monday, UTC,
// because that is how `npm run traffic` can read them.
const LOOKUP_WEEK_KEY = 'bw-lookup-week'
const FIRST_LOOKUP_KEY = 'bw-first-lookup-week'
const WEEK = 7 * 24 * 60 * 60 * 1000
const A_MONDAY = Date.UTC(2026, 0, 5)

/** What a lookup found: the House seat when there is one, else the senators, else nobody. */
export function seatFound(members, delegate) {
  if (members.some((member) => member.chamber === 'house')) return delegate ? 'delegate' : 'house'
  return members.length ? 'senate' : null
}

/**
 * One finished lookup. `by`: 'zip', 'address' or 'saved'.
 * `found`: what seatFound() says.
 */
export function countLookup(by, found) {
  if (!found) return measure('lookup_no_match', { by })
  const count = () => {
    const week = String(Math.floor((Date.now() - A_MONDAY) / WEEK))
    let last = week
    let first = week
    try {
      const saved = localStorage.getItem(LOOKUP_WEEK_KEY)
      localStorage.setItem(LOOKUP_WEEK_KEY, week)
      last = saved
      // Before the first week was kept, a browser kept only its last one.
      first = localStorage.getItem(FIRST_LOOKUP_KEY) ?? saved ?? week
      localStorage.setItem(FIRST_LOOKUP_KEY, first)
    } catch {
      // A browser that cannot remember this week would count the same return
      // again and again, so its lookups never count as a first or a return.
    }
    if (last === null) measure('lookup_first', { by, found })
    else if (last === week) measure('lookup_again', { by, found })
    else measure('lookup_returned', { by, found })
    if (last !== week) sendLookupPilotEvent('rep_lookup', { returning: last !== null, weeks: Math.max(0, week - first) })
  }
  // Two tabs can finish a lookup at the same moment. Where the browser can do
  // that, one waits for the other; where it cannot or will not, count right away.
  const inTurn = async () => navigator.locks.request(LOOKUP_WEEK_KEY, count)
  inTurn().catch(count)
}

export function countLookupError(by) {
  measure('lookup_error', { by })
}
