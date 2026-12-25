import { getCurrentCongress } from '../../shared/congressCalendar.js'
import { getCongressRoster } from './congress'
import { getMembersByCongress } from './memberTerms'

// Fewer than this and a new Congress is still being filled in.
const NEARLY_ALL = { senate: 90, house: 400 }

export async function getChamberRoster(chamber, explicitCongress, now = new Date()) {
  const current = getCurrentCongress(now)
  const congress = explicitCongress ?? current
  let members = await getMembersByCongress(congress, chamber)
  const short = () => members.length < NEARLY_ALL[chamber]

  // Congress.gov can publish the new roster before the historical terms are
  // loaded. Use the scoped endpoint so an old roster can't be labeled current.
  if (short() && congress === current) {
    try {
      const listed = (await getCongressRoster(congress)).filter((member) => member.chamber === chamber)
      if (listed.length > members.length) members = listed
    } catch {
      // An unavailable current roster should leave the prior chamber usable.
    }
  }
  if (short() && explicitCongress == null) {
    const previous = await getMembersByCongress(current - 1, chamber)
    if (previous.length > members.length) return { congress: current - 1, members: previous }
  }
  return { congress, members }
}
