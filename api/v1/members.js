import { validateApiKey } from '../_lib/auth.js'
import { supabaseAdmin } from '../_lib/supabase.js'
import { handleCors, paginatedResponse, errorResponse, parsePagination, nodeHandler } from '../_lib/response.js'
import { logUsage } from '../_lib/usage.js'
import { getDataUpdatedAt } from '../_lib/etlMeta.js'
import { movedMembers, withService } from '../_lib/service.js'

/** Only the members with a seat in this state and chamber. */
function seatedIn(query, { state, chamber }, moved) {
  const here = Object.entries({ state, chamber }).filter(([, value]) => value)
  if (!moved.length) return here.reduce((q, [column, value]) => q.eq(column, value), query)
  // Whoever has moved is found by the seat they hold now, the others by their row.
  const now = moved.filter((m) => here.every(([column, value]) => m[column] === value)).map((m) => m.id)
  const others = [...here.map(([column, value]) => `${column}.eq.${value}`), `id.not.in.(${moved.map((m) => m.id).join(',')})`]
  return query.or([`and(${others.join(',')})`, now.length && `id.in.(${now.join(',')})`].filter(Boolean).join(','))
}

async function route(req) {
  const cors = handleCors(req)
  if (cors) return cors

  const start = Date.now()
  const auth = await validateApiKey(req)
  if (auth.error) return auth.error

  const url = new URL(req.url, 'http://localhost')
  const { offset, limit } = parsePagination(req.url)
  const state = url.searchParams.get('state')?.toUpperCase()
  const asked = url.searchParams.get('chamber')?.toLowerCase()
  const chamber = ['house', 'senate'].includes(asked) ? asked : null
  const party = url.searchParams.get('party')

  const read = async () => {
    // seatedIn writes the state into the text of a query, so only two letters may get there.
    const plain = !state || /^[A-Z]{2}$/.test(state)
    const moved = plain && (state || chamber) ? await movedMembers() : []
    let query = seatedIn(supabaseAdmin.from('politicians').select('*', { count: 'exact' }), { state, chamber }, moved)
    if (party) query = query.ilike('party', `%${party}%`)
    const { data, count: found, error } = await query.order('name').order('id').range(offset, offset + limit - 1)
    if (error) throw error
    return { members: await withService(data || []), count: found }
  }
  const { members, count } = await read().catch(() => ({}))

  if (!members) {
    logUsage(auth.key, '/v1/members', 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch members', 500, 'QUERY_ERROR')
  }

  logUsage(auth.key, '/v1/members', 'GET', 200, Date.now() - start)

  return paginatedResponse(members, offset, limit, count || 0, {
    data_updated_at: await getDataUpdatedAt(),
  })
}

export default nodeHandler(route)

export const config = { runtime: 'nodejs' }
