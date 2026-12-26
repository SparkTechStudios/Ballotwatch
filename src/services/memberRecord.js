import { supabase } from '../lib/supabase'
import { latestMemberStats } from '../../shared/latestMemberStats.js'
import { shapeMemberRecord, newestVotes, RECORD_VOTE_READ, seatOf } from '../../shared/memberRecord.js'
import { memberService, TERM_COLUMNS } from '../../shared/memberService.js'
import { withCandidate, withCandidateCounts, withholdUnnamed } from '../../shared/namedBallot.js'
import { getSeatedCongress } from '../../shared/congressCalendar.js'

/**
 * The "record in 60 seconds" card for one member, shaped by the same pure
 * function the server uses (shared/memberRecord.js), so a client-side visit
 * and the prerendered page show identical facts. Returns null when the member
 * does not exist; throws when the database cannot be reached.
 */
export async function getMemberRecord(bioguideId) {
  const id = String(bioguideId || '').toUpperCase()
  if (!/^[A-Z]\d{6}$/.test(id)) return null

  const [memberRes, termsRes, statsRes, votesRes, metaRes] = await Promise.all([
    supabase.from('politicians').select('id, name, chamber, state, district, party, photo_url').eq('id', id).maybeSingle(),
    supabase.from('member_congress_terms').select(TERM_COLUMNS).eq('bioguide_id', id).order('congress', { ascending: false }),
    latestMemberStats(supabase, id, 'congress, total_votes, yea_count, nay_count, present_count, not_voting_count'),
    withCandidate((extra) => supabase.from('votes')
      .select(`politician_id, roll_call_id, position${extra}, voted_at, source_url, bill_id, bills:bill_id ( id, title )`, { count: 'exact' })
      .eq('politician_id', id)
      .order('voted_at', { ascending: false, nullsFirst: false })
      .limit(RECORD_VOTE_READ)),
    supabase.from('etl_metadata').select('value').eq('key', 'last_successful_run').maybeSingle(),
  ])
  if (memberRes.error) throw new Error(memberRes.error.message)
  if (!memberRes.data) return null
  // Any failed read throws so the page falls back (retry / prerendered copy)
  // instead of showing a real member with no terms, stats, or vote details.
  for (const res of [termsRes, statsRes, votesRes]) {
    if (res.error) throw new Error(res.error.message)
  }

  const votes = newestVotes(votesRes.data)
  const ids = [...new Set(votes.map((v) => v.roll_call_id).filter(Boolean))]
  let rollCalls = []
  let rollCallStats = []
  if (ids.length) {
    const [rcRes, rcsRes] = await Promise.all([
      supabase.from('roll_calls').select('id, question, description, bill_id, official_result').in('id', ids),
      supabase.from('roll_call_stats').select('roll_call_id, dem_yea, dem_nay, rep_yea, rep_nay, ind_yea, ind_nay').in('roll_call_id', ids),
    ])
    if (rcRes.error) throw new Error(rcRes.error.message)
    if (rcsRes.error) throw new Error(rcsRes.error.message)
    rollCalls = await withCandidateCounts(supabase, rcRes.data)
    rollCallStats = rcsRes.data || []
  }

  const questions = new Map(rollCalls.map((r) => [r.id, r.question]))
  return shapeMemberRecord({
    member: memberRes.data,
    terms: termsRes.data || [],
    stats: statsRes.data || null,
    votes: await withholdUnnamed(supabase, votes, (v) => questions.get(v.roll_call_id)),
    voteCount: votesRes.count ?? votes.length,
    rollCalls,
    rollCallStats,
    updatedAt: metaRes.data?.value || null,
  })
}

/**
 * The prerendered page embeds its record as #__bw_page. Use it only when it is
 * a record for this member.
 */
export function recordFromPrerender(data, bioguideId) {
  if (!data || data.kind !== 'record' || !data.id) return null
  if (String(data.id).toUpperCase() !== String(bioguideId || '').toUpperCase()) return null
  if (!Array.isArray(data.recentVotes)) return null
  // A copy from the Congress before says who served in that one.
  if (data.service && data.service.seated !== getSeatedCongress()) return null
  return data
}

/**
 * The facts behind the member tally sentence and FAQ (shared/memberFaq.js):
 * the same politicians row, newest member_stats row and seat rule the
 * prerendered page uses (api/_lib/pages.js getMemberPage), so the text React
 * shows matches the server's FAQPage JSON-LD. Returns null when the member or a
 * read is missing.
 */
export async function getMemberFaqFacts(bioguideId) {
  const id = String(bioguideId || '').toUpperCase()
  if (!/^[A-Z]\d{6}$/.test(id)) return null
  const [memberRes, termsRes, statsRes, lastVoteRes] = await Promise.all([
    supabase.from('politicians').select('name, chamber, party, state, district').eq('id', id).maybeSingle(),
    supabase.from('member_congress_terms').select(TERM_COLUMNS).eq('bioguide_id', id).order('congress', { ascending: false }),
    latestMemberStats(supabase, id, 'congress, total_votes, yea_count, nay_count, present_count, not_voting_count'),
    supabase.from('votes').select('voted_at').eq('politician_id', id).order('voted_at', { ascending: false }).limit(1).maybeSingle(),
  ])
  if (memberRes.error || termsRes.error || statsRes.error || lastVoteRes.error || !memberRes.data) return null
  const member = memberRes.data
  const { state, district } = seatOf(member, memberService(termsRes.data, new Date(), lastVoteRes.data?.voted_at))
  return {
    name: member.name,
    party: member.party,
    state,
    district,
    stats: statsRes.data || null,
  }
}
