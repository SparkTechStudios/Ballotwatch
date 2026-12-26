import { getCurrentCongress } from './congressCalendar.js'
import { totalsAndAbsences, withoutUnnamed } from './namedBallot.js'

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
