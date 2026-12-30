// How the House voted on the bills of its weekly schedule. The one lookup behind
// GET /api/v1/floor/schedule (which the website and the iPhone app read), the
// server-rendered /this-week and its Markdown, so they all say the same.

import { supabaseAdmin } from './supabase.js'
import { deriveResult, officialRollCallUrl, parseRollCallId, rollCallPath, saneTally, tallyFromStats } from './rollCallResult.js'
import { isNamedBallot } from '../../shared/namedBallot.js'
import { officialSteps, stepsKey } from './officialSteps.js'

// Our record of votes starts with the 119th Congress. For an older week "no
// recorded vote" would only mean that we do not have it.
const FIRST_CONGRESS = 119

// A vote on the whole bill or resolution. Any other vote is a step on the way
// (an amendment, sending the bill back), and its result is not the bill's.
const ON_PASSAGE = /\bpassage\b|suspend the rules|agreeing to the (resolution|conference report)|motion to concur/i

async function read(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message || 'query failed')
  return data || []
}

/**
 * The schedule (floorSchedule.js) with `recorded_vote` on each bill: the
 * House's latest vote on passage since that week began, otherwise its latest
 * vote on the bill, or null when there is none. Two reads for the whole list.
 * Throws when a read fails: then nobody may say "voted" or "not voted".
 * Many bills pass without a counted vote, so each one also has `official_steps`
 * (officialSteps.js), which wait at most `waitMs` for Congress.gov.
 */
export async function withRecordedVotes(schedule, waitMs = 4000) {
  const covered = schedule.weeks.filter((w) => w.congress >= FIRST_CONGRESS)
  const billIds = [...new Set(covered.flatMap((w) => w.items.map((i) => i.bill_id)).filter(Boolean))]
  if (!billIds.length) return schedule
  const reading = officialSteps(covered, waitMs)

  const calls = (await read(supabaseAdmin.from('roll_calls')
    .select('id, bill_id, question, description, voted_at, official_result')
    .like('id', 'house-%')
    .in('bill_id', billIds)
    .gte('voted_at', covered.map((w) => w.week).sort()[0])))
    // The election of the Speaker is a vote on a person, never on a bill.
    .filter((c) => !isNamedBallot(c.question))
    .map((c) => ({ ...c, ...parseRollCallId(c.id) }))
    .sort((a, b) => b.session - a.session || b.roll - a.roll)
  const stats = calls.length ? await read(supabaseAdmin.from('roll_call_stats')
    .select('roll_call_id, dem_yea, dem_nay, rep_yea, rep_nay, ind_yea, ind_nay')
    .in('roll_call_id', calls.map((c) => c.id))) : []
  const statsById = new Map(stats.map((s) => [s.roll_call_id, s]))

  const latestVote = (billId, week) => {
    const votes = calls.filter((c) => c.bill_id === billId && c.voted_at >= week)
    const call = votes.find((c) => ON_PASSAGE.test(c.question)) || votes[0]
    if (!call) return null
    const { yea, nay } = tallyFromStats(statsById.get(call.id))
    const sane = saneTally(yea, nay, 'House')
    return {
      roll_call_id: call.id,
      voted_at: call.voted_at,
      question: call.question,
      on_passage: ON_PASSAGE.test(call.question),
      tally: sane ? { yea, nay } : null,
      result: sane ? deriveResult(call.question, yea, nay, 'House', call.description, call.official_result) : null,
      path: rollCallPath(call.id),
      source_url: officialRollCallUrl(call.id),
    }
  }
  const steps = await reading
  return {
    ...schedule,
    weeks: schedule.weeks.map((w) => (!covered.includes(w) ? w : {
      ...w,
      items: w.items.map((i) => (i.bill_id ? { ...i, recorded_vote: latestVote(i.bill_id, w.week), official_steps: steps.get(stepsKey(i.bill_id, w.week)) } : i)),
    })),
  }
}
