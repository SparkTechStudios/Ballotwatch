// What /this-week says about the bills on the House's schedule: the same words
// in the app (ThisWeekOnFloor.jsx), the server-rendered page and its Markdown
// (api/_lib/renderInfo.js).

export const SCHEDULE_LINE = 'The House’s list for the week, and how it voted. Many bills pass by voice, with no recorded vote.'

export const NO_VOTE_YET = 'No recorded vote yet'

// Said of a bill whose official steps could not be read.
export const STEPS_NOT_CHECKED = 'We couldn’t check Congress.gov right now'

const day = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
const decided = (word) => ({ how, date }) => `${word}${how ? ` ${how}` : ''}, ${day(date)}`
const SAY = {
  passed: decided('Passed'),
  failed: decided('Failed'),
  with_president: ({ date }) => `With the President since ${day(date)}`,
  vetoed: decided('Vetoed by the President'),
  law: decided('Became law'),
}

/**
 * How far a bill got, as lines of { step, text }, from its `official_steps`
 * (api/_lib/officialSteps.js): [] when the House has not decided, null when
 * they could not be read. A counted vote on passage says the decision itself,
 * unless its result is missing.
 */
export function howFar(vote, steps) {
  if (steps === null) return [{ text: STEPS_NOT_CHECKED }]
  const counted = ({ step, date }) => ['passed', 'failed'].includes(step) && vote?.on_passage && vote.result && date <= vote.voted_at
  const lines = (steps || []).filter((s) => !counted(s)).map((s) => ({ step: s.step, text: SAY[s.step](s) }))
  return steps && vote === null && !lines.length ? [{ step: 'open', text: NO_VOTE_YET }] : lines
}

// The link to write to your representative about a scheduled bill. "Before the
// vote" only while no vote and no official step shows that the House is done.
export const tellRepLine = (vote, steps) => (steps?.length === 0 && (vote === null || vote?.on_passage === false) ? 'Tell your rep before the vote' : 'Tell your rep what you think')

// Shown when the lookup failed: the rows then say neither "voted" nor "not voted".
export const VOTES_NOT_CHECKED = 'We couldn’t check for votes on these bills right now.'
