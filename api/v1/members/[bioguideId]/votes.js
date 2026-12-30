import { validateApiKey } from '../../../_lib/auth.js'
import { supabaseAdmin } from '../../../_lib/supabase.js'
import { handleCors, paginatedResponse, errorResponse, parsePagination, nodeHandler } from '../../../_lib/response.js'
import { logUsage } from '../../../_lib/usage.js'
import { getDataUpdatedAt } from '../../../_lib/etlMeta.js'
import { voteSourceUrl } from '../../../_lib/rollCallResult.js'
import { BILL_FIELDS, billsForRollCalls } from '../../../_lib/rollCallBills.js'
import { withSummaries } from '../../../_lib/explanations.js'
import { candidateOf, UNNAMED_NOTE, withCandidate, withholdUnnamed } from '../../../../shared/namedBallot.js'

async function route(req) {
  const cors = handleCors(req)
  if (cors) return cors

  const start = Date.now()
  const auth = await validateApiKey(req)
  if (auth.error) return auth.error

  const url = new URL(req.url, 'http://localhost')
  const segments = url.pathname.split('/')
  // /api/v1/members/[bioguideId]/votes -> bioguideId is at index -2
  const bioguideId = segments[segments.length - 2]
  const { offset, limit } = parsePagination(req.url)

  // Verify member exists
  const { data: member, error: memberError } = await supabaseAdmin
    .from('politicians')
    .select('id')
    .eq('id', bioguideId)
    .maybeSingle()

  if (memberError) {
    logUsage(auth.key, `/v1/members/${bioguideId}/votes`, 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch member', 500, 'QUERY_ERROR')
  }
  if (!member) {
    logUsage(auth.key, `/v1/members/${bioguideId}/votes`, 'GET', 404, Date.now() - start)
    return errorResponse(`Member not found: ${bioguideId}`, 404, 'NOT_FOUND')
  }

  const { data: votes, count, error } = await withCandidate((extra) => supabaseAdmin
    .from('votes')
    .select(`
      id, politician_id, bill_id, roll_call_id, position${extra}, voted_at, source_url,
      bills:bill_id ( ${BILL_FIELDS} )
    `, { count: 'exact' })
    .eq('politician_id', bioguideId)
    // Many rows share a date. The id settles their order, so no row is repeated or missed between pages.
    .order('voted_at', { ascending: false })
    .order('id')
    .range(offset, offset + limit - 1))

  if (error) {
    logUsage(auth.key, `/v1/members/${bioguideId}/votes`, 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch votes', 500, 'QUERY_ERROR')
  }

  // A member's vote row often lacks the bill its roll call names. A vote for
  // Speaker whose name is not on record yet is not "Not Voting".
  let rollCallBills
  let shown
  let bills
  try {
    [rollCallBills, shown] = await Promise.all([
      billsForRollCalls((votes || []).filter(v => !v.bill_id).map(v => v.roll_call_id)),
      withholdUnnamed(supabaseAdmin, votes || []),
    ])
    bills = await withSummaries(shown.map(v => v.bills || (!v.bill_id && rollCallBills.get(v.roll_call_id)?.bill) || null))
  } catch {
    logUsage(auth.key, `/v1/members/${bioguideId}/votes`, 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch votes', 500, 'QUERY_ERROR')
  }

  const formatted = shown.map((v, i) => {
    const rc = v.bill_id ? null : rollCallBills.get(v.roll_call_id)
    return {
      id: v.id,
      politician_id: v.politician_id,
      bill_id: v.bill_id || rc?.bill_id || null,
      roll_call_id: v.roll_call_id,
      position: v.position,
      ...(v.position == null ? { position_note: UNNAMED_NOTE } : {}),
      candidate: candidateOf(v),
      voted_at: v.voted_at,
      source_url: voteSourceUrl(v.roll_call_id, v.source_url),
      bill: bills[i],
    }
  })

  logUsage(auth.key, `/v1/members/${bioguideId}/votes`, 'GET', 200, Date.now() - start)

  return paginatedResponse(formatted, offset, limit, count || 0, { data_updated_at: await getDataUpdatedAt() })
}

export default nodeHandler(route)

export const config = { runtime: 'nodejs' }
