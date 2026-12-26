import { supabaseAdmin } from './supabase.js'
import { memberService, TERM_COLUMNS } from '../../shared/memberService.js'

// One member can have 27 rows, one for each Congress since 1973, and one
// answer holds 1,000 rows.
const IDS_PER_READ = 35

/**
 * Members for the public API, each with what the dates in
 * member_congress_terms say (shared/memberService.js):
 *   serving       true, false, or null when nobody can say
 *   served_until  the last day, for somebody who left; else null
 * Throws when the dates cannot be read.
 */
export async function withService(members) {
  const rows = new Map()
  for (let i = 0; i < members.length; i += IDS_PER_READ) {
    const { data, error } = await supabaseAdmin.from('member_congress_terms').select(`bioguide_id, ${TERM_COLUMNS}`)
      .in('bioguide_id', members.slice(i, i + IDS_PER_READ).map((m) => m.id)).limit(1000)
    if (error) throw new Error(`member_congress_terms: ${error.message}`)
    for (const row of data || []) rows.set(row.bioguide_id, [...(rows.get(row.bioguide_id) || []), row])
  }
  return members.map((member) => {
    const { status, until } = memberService(rows.get(member.id))
    return { ...member, serving: status === 'unknown' ? null : status === 'serving', served_until: until }
  })
}
