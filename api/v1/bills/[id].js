import { validateApiKey } from '../../_lib/auth.js'
import { supabaseAdmin } from '../../_lib/supabase.js'
import { handleCors, jsonResponse, errorResponse, nodeHandler } from '../../_lib/response.js'
import { logUsage } from '../../_lib/usage.js'
import { getDataUpdatedAt } from '../../_lib/etlMeta.js'
import { withSummaries } from '../../_lib/explanations.js'

async function route(req) {
  const cors = handleCors(req)
  if (cors) return cors

  const start = Date.now()
  const auth = await validateApiKey(req)
  if (auth.error) return auth.error

  const url = new URL(req.url, 'http://localhost')
  const billId = decodeURIComponent(url.pathname.split('/').pop())

  const { data: bill, error } = await supabaseAdmin
    .from('bills')
    .select('*')
    .eq('id', billId)
    .maybeSingle()

  if (error) {
    logUsage(auth.key, `/v1/bills/${billId}`, 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch bill', 500, 'QUERY_ERROR')
  }
  if (!bill) {
    logUsage(auth.key, `/v1/bills/${billId}`, 'GET', 404, Date.now() - start)
    return errorResponse(`Bill not found: ${billId}`, 404, 'NOT_FOUND')
  }

  // Also fetch its summary and related articles
  let shown
  let articles
  try {
    let articlesError
    [[shown], { data: articles, error: articlesError }] = await Promise.all([
      withSummaries([bill]),
      supabaseAdmin
        .from('bill_articles')
        .select('url, publisher, headline, published_at')
        .eq('bill_id', billId)
        .order('published_at', { ascending: false })
        .limit(10),
    ])
    if (articlesError) throw articlesError
  } catch {
    logUsage(auth.key, `/v1/bills/${billId}`, 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch bill', 500, 'QUERY_ERROR')
  }

  logUsage(auth.key, `/v1/bills/${billId}`, 'GET', 200, Date.now() - start)

  return jsonResponse({
    data: { ...shown, articles: articles || [] },
    meta: { api_version: 'v1', data_updated_at: await getDataUpdatedAt() },
  }, 200, bill.source_url ? { Link: `<${bill.source_url}>; rel="canonical"` } : {})
}

export default nodeHandler(route)

export const config = { runtime: 'nodejs' }
