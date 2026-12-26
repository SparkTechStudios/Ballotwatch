import { supabaseAdmin } from './supabase.js'
import { memberService, TERM_COLUMNS, votesSinceLeaving } from '../../shared/memberService.js'
import { seatOf } from '../../shared/memberRecord.js'
import { getSeatedCongress } from '../../shared/congressCalendar.js'

// One member can have 27 rows, one for each Congress since 1973, and one
// answer holds 1,000 rows.
const IDS_PER_READ = 35
const PAGE = 1000

const byMember = (rows) => {
  const found = new Map()
  for (const row of rows) found.set(row.bioguide_id, [...(found.get(row.bioguide_id) || []), row])
  return found
}

/**
 * Members (politicians rows) for the public API, each in the seat they hold or
 * held last, with what the dates in member_congress_terms say
 * (shared/memberService.js):
 *   serving       true, false, or null when nobody can say
 *   served_until  the last day, for somebody who left; else null
 * Throws when the dates cannot be read.
 */
export async function withService(members, now = new Date()) {
  const rows = []
  for (let i = 0; i < members.length; i += IDS_PER_READ) {
    const { data, error } = await supabaseAdmin.from('member_congress_terms').select(`bioguide_id, ${TERM_COLUMNS}`)
      .in('bioguide_id', members.slice(i, i + IDS_PER_READ).map((m) => m.id)).limit(PAGE)
    if (error) throw new Error(`member_congress_terms: ${error.message}`)
    rows.push(...(data || []))
  }
  const terms = byMember(rows)
  const votes = await votesSinceLeaving(supabaseAdmin, terms, now)
  return members.map((member) => {
    const service = memberService(terms.get(member.id), now, votes.get(member.id))
    const { status, until } = service
    return { ...member, ...seatOf(member, service), serving: status === 'unknown' ? null : status === 'serving', served_until: until }
  })
}

/**
 * A politicians row has the seat of the member's last recorded vote. Whoever
 * has moved to another seat since then is here, with the seat they hold now:
 * [{ id, chamber, state }]. Throws when that cannot be read.
 */
export async function movedMembers(now = new Date()) {
  const { data, error } = await supabaseAdmin.from('member_congress_terms').select(`bioguide_id, ${TERM_COLUMNS}`)
    .eq('congress', getSeatedCongress(now)).is('term_end', null).limit(PAGE)
  if (error) throw new Error(`member_congress_terms: ${error.message}`)
  const seats = new Map()
  for (const [id, rows] of byMember(data || [])) {
    const { status, seat } = memberService(rows, now)
    if (status === 'serving') seats.set(id, seat)
  }
  const moved = []
  for (let from = 0; ; from += PAGE) {
    const { data: people, error: failed } = await supabaseAdmin.from('politicians').select('id, chamber, state').order('id').range(from, from + PAGE - 1)
    if (failed) throw new Error(`politicians: ${failed.message}`)
    for (const { id, chamber, state } of people || []) {
      const seat = seats.get(id)
      if (seat && (seat.chamber !== chamber || seat.state !== state)) moved.push({ id, chamber: seat.chamber, state: seat.state })
    }
    if (!people || people.length < PAGE) return moved
  }
}
