import { validateApiKey } from '../_lib/auth.js'
import { supabaseAdmin } from '../_lib/supabase.js'
import { handleCors, paginatedResponse, errorResponse, parsePagination, nodeHandler } from '../_lib/response.js'
import { logUsage } from '../_lib/usage.js'
import { getDataUpdatedAt } from '../_lib/etlMeta.js'
import { withSummaries } from '../_lib/explanations.js'

async function route(req) {
  const cors = handleCors(req)
  if (cors) return cors

  const start = Date.now()
  const auth = await validateApiKey(req)
  if (auth.error) return auth.error

  const url = new URL(req.url, 'http://localhost')
  const { offset, limit } = parsePagination(req.url)
  const policyArea = url.searchParams.get('policy_area')
  const search = url.searchParams.get('search') || url.searchParams.get('q')
  const dateFrom = url.searchParams.get('date_from')
  const dateTo = url.searchParams.get('date_to')

  let query = supabaseAdmin
    .from('bills')
    .select('*', { count: 'exact' })

  if (policyArea) query = query.ilike('policy_area', `%${policyArea}%`)
  if (search) query = query.ilike('title', `%${search.replace(/[%_*\\]/g, ' ').trim()}%`)
  if (dateFrom) query = query.gte('introduced_at', dateFrom)
  if (dateTo) query = query.lte('introduced_at', dateTo)

  // Many rows share a date. The id settles their order, so no row is repeated or missed between pages.
  query = query.order('introduced_at', { ascending: false, nullsFirst: false }).order('id').range(offset, offset + limit - 1)

  const { data, count, error } = await query

  if (error) {
    logUsage(auth.key, '/v1/bills', 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch bills', 500, 'QUERY_ERROR')
  }

  let bills
  try {
    bills = await withSummaries(data || [])
  } catch {
    logUsage(auth.key, '/v1/bills', 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch bills', 500, 'QUERY_ERROR')
  }

  logUsage(auth.key, '/v1/bills', 'GET', 200, Date.now() - start)

  return paginatedResponse(bills, offset, limit, count || 0, { data_updated_at: await getDataUpdatedAt() })
}

export default nodeHandler(route)

export const config = { runtime: 'nodejs' }
