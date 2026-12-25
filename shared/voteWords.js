// Plain words for a roll-call page, shared by RollCallPage.jsx and the
// server-rendered copy (api/_lib/renderPage.js) so the two never disagree.

const SAY = { Yea: 'Yes', Nay: 'No', Present: 'Present', 'Not Voting': 'Not voting' }

/** "Yea" → "Yes". Unknown words (older votes) pass through. */
export const sayPosition = (position) => SAY[position] || position || ''

// The bill leads when it has a short, readable name; otherwise the question
// Congress was asked leads. The question is always on the page.
const LONG_TITLE = 90
export function voteHeadline({ question, bill }) {
  const asked = question || 'Recorded vote'
  return bill?.title && bill.title.length <= LONG_TITLE
    ? { title: bill.title, billLeads: true, asked }
    : { title: asked, billLeads: false, asked }
}

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** "46 Republicans, 24 Democrats, 1 independent", biggest group first. */
export function partyLine(party, side) {
  if (!party) return ''
  return [
    [party.rep?.[side] || 0, 'Republican'],
    [party.dem?.[side] || 0, 'Democrat'],
    [party.ind?.[side] || 0, 'independent'],
  ].filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([n, name]) => plural(n, name)).join(', ')
}

/** "2 did not vote", "1 answered present, 2 did not vote", or ''. */
export function absentLine(tally) {
  return [
    tally?.present ? `${tally.present} answered present` : '',
    tally?.notVoting ? `${tally.notVoting} did not vote` : '',
  ].filter(Boolean).join(', ')
}
