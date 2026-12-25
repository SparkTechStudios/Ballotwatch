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

const kindOf = (party) => (/^r/i.test(party || '') ? 'rep' : /^d/i.test(party || '') ? 'dem' : /^i/i.test(party || '') ? 'ind' : null)

// Counted from the members' own votes, because the stored split counts an
// independent with the party they sit with. When the page does not hold every
// vote in the tally, the stored split is the honest one.
export function partySplit(votes, stored, tally) {
  const cast = (position) => (votes || []).filter((v) => v.position === position).length
  if (!votes?.length || !tally || cast('Yea') !== tally.yea || cast('Nay') !== tally.nay) return stored || null
  // One member without a party on file, and the split cannot be counted here.
  if (votes.some((v) => (v.position === 'Yea' || v.position === 'Nay') && !kindOf(v.member?.party))) return stored || null
  const out = { dem: { yea: 0, nay: 0 }, rep: { yea: 0, nay: 0 }, ind: { yea: 0, nay: 0 } }
  for (const { position, member } of votes) {
    const side = { Yea: 'yea', Nay: 'nay' }[position]
    if (side) out[kindOf(member?.party)][side] += 1
  }
  return out
}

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
