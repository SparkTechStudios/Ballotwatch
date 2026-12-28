import { validateApiKey } from '../_lib/auth.js'
import { supabaseAdmin } from '../_lib/supabase.js'
import { handleCors, jsonResponse, errorResponse, nodeHandler } from '../_lib/response.js'
import { logUsage } from '../_lib/usage.js'
import { getDataUpdatedAt } from '../_lib/etlMeta.js'
import { allRows } from '../../shared/allRows.js'
import { totalsAndAbsences, withoutUnnamed } from '../../shared/namedBallot.js'
import { votesComparedWith } from '../../shared/caucus.js'

// Independents without a caucus are read and left out, so that the list is as long as it was asked for.
const SPARE = 20

// Twenty reads for one small answer that changes once a night, so an instance keeps it for a while.
const AREAS_TTL_MS = 15 * 60_000
let areasMemo = { areas: null, at: 0 }

async function billsByArea() {
  if (areasMemo.areas && Date.now() - areasMemo.at < AREAS_TTL_MS) return areasMemo.areas
  // In the order of the index on policy_area, which leaves out the many older bills without one.
  const rows = await allRows(() => supabaseAdmin
    .from('bills')
    .select('policy_area')
    .not('policy_area', 'is', null)
    .order('policy_area'), 'id')

  const counts = {}
  for (const bill of rows) {
    counts[bill.policy_area] = (counts[bill.policy_area] || 0) + 1
  }

  const areas = Object.entries(counts)
    .map(([area, count]) => ({ policy_area: area, bill_count: count }))
    .sort((a, b) => b.bill_count - a.bill_count)
  areasMemo = { areas, at: Date.now() }
  return areas
}

async function route(req) {
  const cors = handleCors(req)
  if (cors) return cors

  const start = Date.now()
  const auth = await validateApiKey(req)
  if (auth.error) return auth.error

  const url = new URL(req.url, 'http://localhost')
  const type = url.searchParams.get('type') || 'party_loyalty'
  const chamber = url.searchParams.get('chamber')?.toLowerCase()
  const limitParam = Math.min(100, Math.max(1, parseInt(url.searchParams.get('limit') || '20', 10) || 20))

  try {
    if (type === 'party_loyalty') {
      let query = supabaseAdmin
        .from('member_stats')
        .select(`
          politician_id, congress, party_loyalty_pct, total_votes,
          politicians:politician_id (
            id, name, chamber, state, district, party
          )
        `)
        .gt('total_votes', 10)
        // Nobody agrees or disagrees with a party before the first yes or no vote.
        .or('yea_count.gt.0,nay_count.gt.0')
        .order('party_loyalty_pct', { ascending: false })
        .limit(limitParam + SPARE)

      if (chamber) {
        // Filter via join - get politicians in that chamber
        const { data: chamberMembers } = await supabaseAdmin
          .from('politicians')
          .select('id')
          .eq('chamber', chamber)

        if (chamberMembers) {
          const ids = chamberMembers.map(m => m.id)
          query = query.in('politician_id', ids)
        }
      }

      const { data, error } = await query
      if (error) throw error

      const rankings = (data || []).filter((r) => votesComparedWith(r.politician_id, r.politicians?.party)).slice(0, limitParam)
      logUsage(auth.key, '/v1/stats', 'GET', 200, Date.now() - start)
      return jsonResponse({
        data: { type: 'party_loyalty', rankings },
        meta: { api_version: 'v1', data_updated_at: await getDataUpdatedAt() },
      })
    }

    if (type === 'attendance') {
      // Votes for Speaker whose names are not on record yet are not missed
      // votes. Everyone is read, because without them the order can be another.
      const read = () => supabaseAdmin
        .from('member_stats')
        .select(`
          politician_id, congress, total_votes, not_voting_count,
          politicians:politician_id (
            id, name, chamber, state, district, party
          )
        `)
        .gt('total_votes', 0)
        .order('not_voting_count', { ascending: true })
        .limit(1000)

      const { res, absences } = await totalsAndAbsences(supabaseAdmin, read)
      if (res.error) throw res.error

      const counted = (res.data || [])
        .map(row => withoutUnnamed(row, absences.filter(a => a.politician_id === row.politician_id)))
        .sort((a, b) => a.not_voting_count - b.not_voting_count)
        .slice(0, limitParam)
      const ranked = counted.map(row => ({
        ...row,
        attendance_pct: row.total_votes > 0
          ? Math.round(((row.total_votes - row.not_voting_count) / row.total_votes) * 100)
          : 0,
      }))

      logUsage(auth.key, '/v1/stats', 'GET', 200, Date.now() - start)
      return jsonResponse({
        data: { type: 'attendance', rankings: ranked },
        meta: { api_version: 'v1', data_updated_at: await getDataUpdatedAt() },
      })
    }

    if (type === 'bills_by_area') {
      const areas = await billsByArea()

      logUsage(auth.key, '/v1/stats', 'GET', 200, Date.now() - start)
      return jsonResponse({
        data: { type: 'bills_by_area', areas },
        meta: { api_version: 'v1', data_updated_at: await getDataUpdatedAt() },
      })
    }

    logUsage(auth.key, '/v1/stats', 'GET', 400, Date.now() - start)
    return errorResponse(
      `Invalid type: ${type}. Valid types: party_loyalty, attendance, bills_by_area`,
      400,
      'INVALID_PARAMETER'
    )
  } catch (err) {
    logUsage(auth.key, '/v1/stats', 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch stats', 500, 'QUERY_ERROR')
  }
}

export default nodeHandler(route)

export const config = { runtime: 'nodejs' }
