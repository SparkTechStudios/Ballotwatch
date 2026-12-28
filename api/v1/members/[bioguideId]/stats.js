import { validateApiKey } from '../../../_lib/auth.js'
import { supabaseAdmin } from '../../../_lib/supabase.js'
import { handleCors, jsonResponse, errorResponse, nodeHandler } from '../../../_lib/response.js'
import { logUsage } from '../../../_lib/usage.js'
import { getDataUpdatedAt } from '../../../_lib/etlMeta.js'
import { congressGovMemberUrl } from '../../../_lib/site.js'
import { withService } from '../../../_lib/service.js'
import { totalsAndAbsences, withoutUnnamed } from '../../../../shared/namedBallot.js'
import { partyAgreement } from '../../../../shared/latestMemberStats.js'

async function route(req) {
  const cors = handleCors(req)
  if (cors) return cors

  const start = Date.now()
  const auth = await validateApiKey(req)
  if (auth.error) return auth.error

  const url = new URL(req.url, 'http://localhost')
  const segments = url.pathname.split('/')
  const bioguideId = segments[segments.length - 2]

  // Verify member exists
  const { data: row, error: rowError } = await supabaseAdmin
    .from('politicians')
    .select('id, name, chamber, state, district, party')
    .eq('id', bioguideId)
    .maybeSingle()

  if (rowError) {
    logUsage(auth.key, `/v1/members/${bioguideId}/stats`, 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch member', 500, 'QUERY_ERROR')
  }
  if (!row) {
    logUsage(auth.key, `/v1/members/${bioguideId}/stats`, 'GET', 404, Date.now() - start)
    return errorResponse(`Member not found: ${bioguideId}`, 404, 'NOT_FOUND')
  }

  const read = () => supabaseAdmin
    .from('member_stats')
    .select('*')
    .eq('politician_id', bioguideId)
    .order('congress', { ascending: false })

  // A vote for Speaker whose name is not on record yet is not a missed vote.
  const [{ res, absences }, [member]] = await Promise.all([
    totalsAndAbsences(supabaseAdmin, read, bioguideId).catch((error) => ({ res: { error }, absences: [] })),
    withService([row]).catch(() => []),
  ])

  if (res.error || !member) {
    logUsage(auth.key, `/v1/members/${bioguideId}/stats`, 'GET', 500, Date.now() - start)
    return errorResponse('Failed to fetch stats', 500, 'QUERY_ERROR')
  }

  logUsage(auth.key, `/v1/members/${bioguideId}/stats`, 'GET', 200, Date.now() - start)

  const sourceUrl = congressGovMemberUrl(member.id)
  return jsonResponse({
    data: {
      member,
      stats: (res.data || []).map(s => ({ ...withoutUnnamed(s, absences), party_loyalty_pct: partyAgreement(s, member) })),
      source_url: sourceUrl,
    },
    meta: { api_version: 'v1', source_url: sourceUrl, data_updated_at: await getDataUpdatedAt() },
  }, 200, { Link: `<${sourceUrl}>; rel="canonical"` })
}

export default nodeHandler(route)

export const config = { runtime: 'nodejs' }
