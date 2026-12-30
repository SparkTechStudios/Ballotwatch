import { supabase } from '../lib/supabase'
import { seatedCongress } from '../../shared/censusVintage.js'
import { congressFirstDay, newCongressNote } from '../../shared/memberService.js'
import { getServices } from './memberTerms'

const FIRST_DAYS_MS = 60 * 24 * 60 * 60 * 1000
const isNew = (congress) => Date.now() - Date.parse(congressFirstDay(congress)) < FIRST_DAYS_MS

// While nobody is listed in a Congress yet, Congress.gov takes 5 to 15 seconds
// to say so, or gives no answer. Nobody waits longer than this for it.
const NEW_CONGRESS_WAIT_MS = 8000
export const listWait = (congress) => (isNew(congress) ? { timeout: NEW_CONGRESS_WAIT_MS } : {})

/**
 * Congress.gov's list of everyone who sits in Congress now, page by page. Each
 * Congress has its own address there, so no cache on the way can mix two of
 * them. In the first days of a Congress no answer means no list yet: our own
 * dates go on alone (putRight).
 */
export async function openMemberList(api, limit) {
  const congress = seatedCongress()
  const services = getServices() // for putRight, asked for at the same time
  const page = async (offset) => {
    try {
      return (await api.get(`/member/congress/${congress}`, { params: { limit, offset, currentMember: true }, ...listWait(congress) })).data
    } catch (error) {
      if (isNew(congress)) return { members: [] }
      throw error
    }
  }
  return { congress, services, page, first: await page(0) }
}

/** Noon on January 3 went by while the list was read: its members are not in office any more. */
export const isOver = (congress) => congress !== seatedCongress()

// 535 seats and six delegates, less a few empty ones. A shorter list is still
// being filled: Congress.gov can take a day or more after January 3.
const COMPLETE = 500

/** A seat in Congress.gov's own form. */
const seatFields = ({ chamber, state, district }) => ({
  state,
  district: chamber === 'house' ? Number(district) : null,
  terms: { item: [{ chamber: chamber === 'senate' ? 'Senate' : 'House of Representatives' }] },
})

// The list has a member in the seat they had before: Kevin Hern in the House,
// after he had moved to the Senate.
function hasOldSeat(member, { chamber, district }) {
  const listed = member.terms?.item?.at(-1)?.chamber
  if (!listed) return false
  return /senate/i.test(listed) !== (chamber === 'senate')
    || (chamber === 'house' && member.district != null && Number(member.district) !== Number(district))
}

let datesUnread = false

/**
 * That list can be days late. The dates we keep ourselves
 * (member_congress_terms) put it right: nobody who has left this Congress stays
 * on it, everybody stands with the seat they hold now, and while the list is
 * short, members it does not have yet are added.
 */
export async function putRight({ congress, services: asked, members }) {
  const services = await asked
  datesUnread = Boolean(services.unread)
  const hasLeft = (id) => services.get(id)?.status === 'left' && Number(services.get(id).seat.congress) === congress
  const here = members.filter((m) => !hasLeft(m.bioguideId)).map((m) => {
    const service = services.get(m.bioguideId)
    return service?.status === 'serving' && hasOldSeat(m, service.seat) ? { ...m, ...seatFields(service.seat) } : m
  })
  if (here.length >= COMPLETE) return here
  const listed = new Set(here.map((m) => m.bioguideId))
  const missing = [...services].filter(([id, { status }]) => status === 'serving' && !listed.has(id)).map(([id]) => id)
  if (!missing.length) return here
  const { data, error } = await supabase.from('politicians').select('id, name, party, photo_url').in('id', missing)
  if (error) {
    console.warn('[memberList] Names could not be read', error.message)
    return here
  }
  return here.concat(data.map((p) => ({
    bioguideId: p.id,
    name: p.name.replace(/^(.+) (\S+)$/, '$2, $1'),
    partyName: p.party,
    depiction: { imageUrl: p.photo_url },
    ...seatFields(services.get(p.id).seat),
  })))
}

/**
 * What to say next to a list of members while a new Congress is still being
 * filled in, or when our own dates could not be read; '' otherwise.
 */
export function listNote(members) {
  const congress = seatedCongress()
  if (isNew(congress) && members.length < COMPLETE) return newCongressNote(congress)
  return datesUnread ? 'We could not check just now whether anybody here has left office in the last few days.' : ''
}
