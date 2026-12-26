import { validateApiKey } from '../_lib/auth.js'
import { supabaseAdmin } from '../_lib/supabase.js'
import { handleCors, paginatedResponse, errorResponse, parsePagination, nodeHandler } from '../_lib/response.js'
import { logUsage } from '../_lib/usage.js'
import { getDataUpdatedAt } from '../_lib/etlMeta.js'
import { billsForRollCalls, candidatesForVotes, rollCallIdsForVotes } from '../_lib/rollCallBills.js'
import { summariesById } from '../_lib/explanations.js'
import { CANDIDATE, UNNAMED_NOTE, withholdUnnamed } from '../../shared/namedBallot.js'

async function route(req) {
  const cors = handleCors(req)
  if (cors) return cors

  const start = Date.now()
  const auth = await validateApiKey(req)
  if (auth.error) return auth.error

  const url = new URL(req.url, 'http://localhost')
  const { offset, limit } = parsePagination(req.url)
  const chamber = url.searchParams.get('chamber')?.toLowerCase()
  const dateFrom = url.searchParams.get('date_from')
  const dateTo = url.searchParams.get('date_to')

  // Use the view for enriched vote data
  let query = supabaseAdmin
    .from('recent_votes_with_details')
    .select('*', { count: 'exact' })

  if (chamber && ['house', 'senate'].includes(chamber)) query = query.eq('chamber', chamber)
  if (dateFrom) query = query.gte('voted_at', dateFrom)
  if (dateTo) query = query.lte('voted_at', dateTo)

  // Many rows share a date. The id settles their order, so no row is repeated or missed between pages.
  query = query.order('voted_at', { ascending: false }).order('id').range(offset, offset + limit - 1)

  const { data, count, error } = await query

  if (error) {
    logUsage(auth.key, '/v1/votes', 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch votes', 500, 'QUERY_ERROR')
  }

  let rows
  try {
    rows = await withholdUnnamed(supabaseAdmin, await withCandidates(await withBillSummaries(await withRollCallBills(data || []))))
    rows = rows.map((r) => (r.position == null ? { ...r, position_note: UNNAMED_NOTE } : r))
  } catch {
    logUsage(auth.key, '/v1/votes', 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch votes', 500, 'QUERY_ERROR')
  }

  logUsage(auth.key, '/v1/votes', 'GET', 200, Date.now() - start)

  return paginatedResponse(rows, offset, limit, count || 0, { data_updated_at: await getDataUpdatedAt() })
}

// The view joins each member's vote to its own bill_id, which is often empty
// when the roll call names a bill. Add the roll call id and fill the bill
// columns the row already has from the roll call's bill.
export async function withRollCallBills(rows) {
  const missingIds = rows.filter((r) => r.roll_call_id == null).map((r) => r.id)
  const rollCallOf = missingIds.length ? await rollCallIdsForVotes(missingIds) : new Map()
  const withIds = rows.map((r) => (r.roll_call_id == null ? { ...r, roll_call_id: rollCallOf.get(r.id) ?? null } : r))
  const bills = await billsForRollCalls(withIds.filter((r) => !r.bill_id).map((r) => r.roll_call_id))
  return withIds.map((r) => {
    const rc = r.bill_id ? null : bills.get(r.roll_call_id)
    if (!rc) return r
    const b = rc.bill || {}
    const filled = { ...r, bill_id: rc.bill_id }
    const columns = { bill_title: b.title, bill_crs_summary: b.crs_summary, bill_policy_area: b.policy_area, bill_source_url: b.source_url }
    for (const [key, value] of Object.entries(columns)) if (key in r) filled[key] = value ?? null
    return filled
  })
}

// The view fills bill_summary from `bills.summary`, which is not the bill's
// summary (billSummary.js). Every row gets the real one, and who wrote it.
export async function withBillSummaries(rows) {
  const summaries = await summariesById(rows.map((r) => r.bill_id))
  return rows.map((r) => {
    const { summary = null, summary_source = null } = summaries.get(r.bill_id) || {}
    return { ...r, bill_summary: summary, bill_summary_source: summary_source }
  })
}

// Every row has `candidate`: who the member named for Speaker, else null.
export async function withCandidates(rows) {
  const names = await candidatesForVotes(rows.filter((r) => r.position === CANDIDATE && !r.candidate).map((r) => r.id))
  return rows.map((r) => ({ ...r, candidate: r.candidate || names.get(r.id) || null }))
}

export default nodeHandler(route)

export const config = { runtime: 'nodejs' }
