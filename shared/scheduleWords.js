// What /this-week says about the bills on the House's schedule: the same words
// in the app (ThisWeekOnFloor.jsx), the server-rendered page and its Markdown
// (api/_lib/renderInfo.js).

export const SCHEDULE_LINE = 'The House’s list for the week, and how it voted. Many bills pass by voice, with no recorded vote.'

export const NO_VOTE_YET = 'No recorded vote yet'

// The link to write to your representative about a scheduled bill. "Before the
// vote" only while we know of none on passage.
export const tellRepLine = (vote) => (vote === null || vote?.on_passage === false ? 'Tell your rep before the vote' : 'Tell your rep what you think')

// Shown when the lookup failed: the rows then say neither "voted" nor "not voted".
export const VOTES_NOT_CHECKED = 'We couldn’t check for votes on these bills right now.'
