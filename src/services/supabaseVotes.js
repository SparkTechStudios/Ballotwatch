import { latestMemberStats } from '../../shared/latestMemberStats.js'
import { supabase } from '../lib/supabase'
import { voteSourceUrl } from '../../api/_lib/rollCallResult.js'
import { candidateOf, withholdUnnamed } from '../../shared/namedBallot.js'

const dayOf = (vote) => String(vote.voted_at || '').slice(0, 10)
const rollOf = (vote) => Number(String(vote.roll_call_id || '').split('-').at(-1)) || 0

/**
 * The newest votes, the newest first, also within a day. `next` is the first
 * one that is left out, if there is one. When that is of the same day as the
 * oldest vote, that day is there in part only, in no certain order. Without it
 * these are all votes since the day after.
 */
function newestFirst(votes, next) {
  const whole = next ? votes.filter((vote) => dayOf(vote) !== dayOf(next)) : votes
  return [...(whole.length ? whole : votes)].sort((a, b) => dayOf(b).localeCompare(dayOf(a)) || rollOf(b) - rollOf(a))
}

/**
 * Fetch voting dashboard data for a member from Supabase.
 * Returns votes with joined bill data, roll_call_stats (if populated), and
 * member stats. Null when Supabase has no votes of this member. `unread` says
 * that the votes could not be read, which is something else, and
 * `splitsMissing` on how many of the yes and no votes it is not known how the
 * parties voted. With a day in `before` these are only votes from before it.
 *
 * roll_call_stats is fetched in a second query keyed by roll_call_id. If the
 * table doesn't exist (migration 002 not yet run) or an entry is missing
 * (ETL hasn't populated it yet), the Voting Pattern Analysis classifier
 * gracefully degrades to 2-signal mode.
 */
export async function getMemberDashboardData(politicianId, limit = 500, now = new Date(), before = null) {
  try {
    // Fetch votes with bill data
    let query = supabase
      .from('votes')
      .select(`
        *,
        bills:bill_id (
          id,
          title,
          crs_summary,
          policy_area,
          source_url
        )
      `)
      .eq('politician_id', politicianId)
    if (before) query = query.lt('voted_at', before)
    const { data: readVotes, error: votesError } = await query
      .order('voted_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(limit + 1)

    if (votesError) {
      console.warn('[SupabaseVotes] Votes query failed:', votesError.message)
    }

    // Fetch member stats separately (single row)
    const { data: stats, error: statsError } = await latestMemberStats(supabase, politicianId, '*', now)

    if (statsError) {
      console.warn('[SupabaseVotes] Stats query failed:', statsError.message)
    }

    // Fetch ETL staleness
    const { data: metadata } = await supabase
      .from('etl_metadata')
      .select('value')
      .eq('key', 'last_successful_run')
      .maybeSingle()

    const lastRun = metadata?.value ? new Date(metadata.value) : null
    const isStale = lastRun
      ? (Date.now() - lastRun.getTime()) > 48 * 60 * 60 * 1000
      : true

    if (votesError || (statsError && !readVotes?.length)) return { unread: true, votes: [], stats: stats || null, lastRun, isStale }
    if (!readVotes || readVotes.length === 0) {
      return null // Signal to fall back to live API
    }
    const complete = readVotes.length <= limit
    const votes = newestFirst(readVotes.slice(0, limit), readVotes[limit])

    // Fetch roll_call_stats and roll_calls for the vote set in parallel.
    // Both tables key off roll_call_id; this is two batched IN queries.
    // Each table may not exist yet (migration not run) — graceful degradation.
    //
    // Use allSettled so a transient network failure on one query doesn't
    // erase the other's good data. Promise.all would reject the whole
    // expression on first rejection.
    const rollCallIds = [...new Set(votes.map(v => v.roll_call_id).filter(Boolean))]
    const rollCallStatsMap = new Map()
    const rollCallsMap = new Map()
    let questionsRead = false
    if (rollCallIds.length > 0) {
      const [statsSettled, callsSettled] = await Promise.allSettled([
        supabase
          .from('roll_call_stats')
          .select('roll_call_id, dem_yea, dem_nay, rep_yea, rep_nay, ind_yea, ind_nay')
          .in('roll_call_id', rollCallIds),
        supabase
          .from('roll_calls')
          .select('id, bill_id, question, description')
          .in('id', rollCallIds),
      ])

      if (statsSettled.status === 'fulfilled') {
        const statsRes = statsSettled.value
        if (statsRes.error) {
          if (!statsRes.error.message?.includes('does not exist')) {
            console.warn('[SupabaseVotes] roll_call_stats query failed:', statsRes.error.message)
          }
        } else if (Array.isArray(statsRes.data)) {
          for (const r of statsRes.data) rollCallStatsMap.set(r.roll_call_id, r)
        }
      } else {
        console.warn('[SupabaseVotes] roll_call_stats query rejected:', statsSettled.reason)
      }

      if (callsSettled.status === 'fulfilled') {
        const callsRes = callsSettled.value
        if (callsRes.error) {
          if (!callsRes.error.message?.includes('does not exist')) {
            console.warn('[SupabaseVotes] roll_calls query failed:', callsRes.error.message)
          }
        } else if (Array.isArray(callsRes.data)) {
          questionsRead = true
          for (const r of callsRes.data) rollCallsMap.set(r.id, r)
        }
      } else {
        console.warn('[SupabaseVotes] roll_calls query rejected:', callsSettled.reason)
      }
    }

    // Older votes are added to a list for good, so without the questions they wait for another try.
    if (before && rollCallIds.length && !questionsRead) return { unread: true, votes: [] }

    // Without the questions any House "Not Voting" may be a vote for Speaker
    // whose name is not on record, so then none of them is shown as missed.
    const shown = questionsRead
      ? await withholdUnnamed(supabase, votes, v => rollCallsMap.get(v.roll_call_id)?.question)
      : votes.map(v => (v.position === 'Not Voting' && /^house-/i.test(v.roll_call_id || '') ? { ...v, position: null } : v))

    return {
      // Whether these are all of the member's votes, or only the newest ones.
      complete,
      splitsMissing: votes.filter((v) => /^(yea|yes|nay|no)$/i.test(v.position || '') && !rollCallStatsMap.has(v.roll_call_id)).length,
      votes: shown.map(v => ({
        politician_id: v.politician_id,
        bill_id: v.bill_id,
        roll_call_id: v.roll_call_id,
        position: v.position,
        candidate: candidateOf(v), // the select above is `*`, so the name comes along
        voted_at: v.voted_at,
        source_url: voteSourceUrl(v.roll_call_id, v.source_url),
        bill: v.bills || null,
        roll_call_stats: v.roll_call_id ? rollCallStatsMap.get(v.roll_call_id) ?? null : null,
        roll_call: v.roll_call_id ? rollCallsMap.get(v.roll_call_id) ?? null : null,
      })),
      stats: stats || null,
      lastRun,
      isStale,
    }
  } catch (err) {
    console.error('[SupabaseVotes] Dashboard query failed:', err)
    return { unread: true, votes: [], stats: null }
  }
}

/**
 * The votes that come after `votes` in the list. Those end with a whole day, so
 * what is missing is from before it, also when new votes have come in since.
 */
export const getOlderVotes = (politicianId, votes) => getMemberDashboardData(politicianId, 500, new Date(), dayOf(votes.at(-1)))
