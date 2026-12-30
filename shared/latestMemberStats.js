import { getCurrentCongress } from './congressCalendar.js'
import { totalsAndAbsences, withoutUnnamed } from './namedBallot.js'
import { votesComparedWith } from './caucus.js'

/**
 * How often a member ({ id, party }) voted with the majority of their party, or
 * of the one they caucus with, in percent. Null while they have no yes or no
 * vote: on the first days of a Congress there may only be ballots for Speaker,
 * and the stored 0 would say "never". Null too for an independent without a
 * caucus, whose stored 100 compares them with themselves.
 */
export const partyAgreement = (stats, { id, party }) =>
  ((Number(stats?.yea_count) || 0) + (Number(stats?.nay_count) || 0) > 0 && stats.party_loyalty_pct != null && votesComparedWith(id, party)
    ? Math.round(stats.party_loyalty_pct) : null)

// A member can have a prior Congress's stats while the new Congress is empty
// or while that member has yet to record a vote. `columns` needs congress,
// total_votes and not_voting_count.
export async function latestMemberStats(supabase, id, columns, now = new Date()) {
  const read = () => supabase.from('member_stats').select(columns)
    .eq('politician_id', id)
    .lte('congress', getCurrentCongress(now))
    .gt('total_votes', 0)
    .order('congress', { ascending: false })
    .limit(1)
    .maybeSingle()
  // A vote for Speaker whose name is not on record is not a missed vote. If
  // that cannot be checked, the totals were not read.
  try {
    const { res, absences } = await totalsAndAbsences(supabase, read, id)
    return res.error ? res : { ...res, data: withoutUnnamed(res.data, absences) }
  } catch (error) {
    return { data: null, error }
  }
}
