import { supabaseAdmin } from './supabase.js'

// `votes.bill_id` is written once, when a member's vote is first loaded, and
// stays empty when the roll call only names its bill on a later run. The
// roll call is the source, as in mcpTools.js; a vote's own bill wins when set.
// A bill's `summary` is added after the read (withSummaries in explanations.js).
export const BILL_FIELDS = 'id, title, crs_summary, policy_area, source_url'

// roll_call_id -> { bill_id, bill } for every roll call that names a bill.
export async function billsForRollCalls(ids) {
  const out = new Map()
  const unique = [...new Set((ids || []).filter(Boolean))]
  if (!unique.length) return out
  const { data, error } = await supabaseAdmin
    .from('roll_calls')
    .select(`id, bill_id, bills:bill_id ( ${BILL_FIELDS} )`)
    .in('id', unique)
  if (error) throw new Error(`roll_calls: ${error.message || 'query failed'}`)
  for (const rc of data || []) {
    if (rc.bill_id) out.set(rc.id, { bill_id: rc.bill_id, bill: rc.bills || null })
  }
  return out
}

// vote id -> the person named, for vote rows from the view when it does not
// carry the name. Nothing is read unless a row is a vote by name.
export async function candidatesForVotes(voteIds) {
  const out = new Map()
  if (!voteIds?.length) return out
  const { data, error } = await supabaseAdmin.from('votes').select('id, candidate').in('id', voteIds)
  if (error) throw new Error(`votes: ${error.message || 'query failed'}`)
  for (const v of data || []) out.set(v.id, v.candidate || null)
  return out
}

// vote id -> roll_call_id, for rows (such as the recent_votes_with_details
// view) that do not carry the roll call.
export async function rollCallIdsForVotes(voteIds) {
  const out = new Map()
  const unique = [...new Set((voteIds || []).filter((id) => id != null))]
  if (!unique.length) return out
  const { data, error } = await supabaseAdmin.from('votes').select('id, roll_call_id').in('id', unique)
  if (error) throw new Error(`votes: ${error.message || 'query failed'}`)
  for (const v of data || []) out.set(v.id, v.roll_call_id || null)
  return out
}
