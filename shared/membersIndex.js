// The public members index (/members), shared by the server loader and
// renderer (api/_lib/pages.js, api/_lib/renderMembers.js) and the React page,
// so the prerendered list and the client list are the same members, grouped
// and described the same way.

import { houseSeatTitle, ordinalCongress, partyLetter, seatOf } from './memberRecord.js'
import { isDelegateJurisdiction } from './atLargeStates.js'
import { memberService, newCongressNote, TERM_COLUMNS, votesSinceLeaving } from './memberService.js'

import { getCurrentCongress, getSeatedCongress } from './congressCalendar.js'

export const MEMBERS_H1 = 'Members of Congress'

export function membersIndexTitle(congress) {
  return congress ? `${MEMBERS_H1}, ${ordinalCongress(congress)} Congress` : MEMBERS_H1
}

export function membersIndexDescription(congress) {
  const session = congress ? ` of the ${ordinalCongress(congress)} U.S. Congress` : ' of the U.S. Congress'
  return `Every member${session} with a recorded vote: senators, representatives and delegates, each linked to a source-cited voting record.`
}

async function allRows(query, orderBy) {
  const rows = []
  const pageSize = 1000
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query().order(orderBy).range(offset, offset + pageSize - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data || []))
    if (!data || data.length < pageSize) return rows
  }
}

const byMember = (terms) => {
  const rows = new Map()
  for (const t of terms || []) rows.set(t.bioguide_id, [...(rows.get(t.bioguide_id) || []), t])
  return rows
}

export async function loadMembersIndex(supabase, now = new Date()) {
  const current = getCurrentCongress(now)
  const statsQuery = () => supabase.from('member_stats').select('congress, politician_id')
    .gt('total_votes', 0)
  const { data: latest, error } = await statsQuery().lte('congress', current)
    .order('congress', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error(error.message)
  const congress = latest?.congress ?? current

  const seated = getSeatedCongress(now)
  const [politicians, stats, terms] = await Promise.all([
    allRows(() => supabase.from('politicians').select('id, name, chamber, state, district, party'), 'id'),
    allRows(() => statsQuery().eq('congress', congress), 'politician_id'),
    // Two Congresses tell who serves now and who left.
    allRows(() => supabase.from('member_congress_terms').select(`bioguide_id, ${TERM_COLUMNS}`)
      .in('congress', [seated, seated - 1]).order('bioguide_id').order('congress'), 'term_start'),
  ])
  const votes = await votesSinceLeaving(supabase, byMember(terms), now)
  return { congress, seated, ...shapeMembers({ politicians, votedIds: new Set(stats.map((row) => row.politician_id)), terms, votes, now }) }
}

export const MEMBER_GROUPS = [
  ['senate', 'Senate'],
  ['house', 'House of Representatives'],
  ['delegates', 'Delegates and Resident Commissioner'],
  ['former', 'Former Members'],
]

// "Senator", "Representative, district 11". No title while nobody can say
// whether they serve; the heading above them names the chamber.
export function memberSeat(m) {
  const title = m.current === null ? '' : m.chamber === 'senate' ? 'Senator' : houseSeatTitle(m.state)
  return [title, m.district && `district ${m.district}`].filter(Boolean).join(', ')
}

/** "D · California · Representative, district 11" */
export function memberMeta(m, stateName) {
  return [partyLetter(m.party), stateName(m.state) || m.state, memberSeat(m)].filter(Boolean).join(' · ')
}

// Politicians with at least one recorded vote (the same gate as
// sitemap-members.xml and the member pages). `current` is false only for a
// member who left (memberService.js), who goes to the former ones, and null
// while nobody can say: they stay in their chamber and `note` says why.
//   politicians  rows: id, name, chamber, state, district, party
//   votedIds     Set of politician ids with total_votes > 0
//   terms        member_congress_terms rows: bioguide_id and TERM_COLUMNS
//   votes        votesSinceLeaving for those rows
export function shapeMembers({ politicians, votedIds, terms, votes = new Map(), now = new Date() }) {
  const rowsById = byMember(terms)
  let awaiting = null
  const members = (politicians || []).filter((p) => votedIds.has(p.id)).map((p) => {
    const service = memberService(rowsById.get(p.id), now, votes.get(p.id))
    awaiting ??= service.awaiting
    return { id: p.id, name: p.name, ...seatOf(p, service), party: p.party, current: { serving: true, left: false }[service.status] ?? null }
  })
  return { members, total: members.length, note: awaiting && newCongressNote(awaiting) }
}

export function groupMembers(members) {
  const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''))
  const current = members.filter((m) => m.current !== false)
  return {
    senate: current.filter((m) => m.chamber === 'senate').sort(byName),
    house: current.filter((m) => m.chamber === 'house' && !isDelegateJurisdiction(m.state)).sort(byName),
    delegates: current.filter((m) => m.chamber === 'house' && isDelegateJurisdiction(m.state)).sort(byName),
    former: members.filter((m) => m.current === false).sort(byName),
  }
}
