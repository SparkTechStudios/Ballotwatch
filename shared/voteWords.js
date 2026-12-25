// Plain words for a roll-call page, shared by RollCallPage.jsx and the
// server-rendered copy (api/_lib/renderPage.js) so the two never disagree.

import { officialRollCallUrl, resultKind, TIED } from '../api/_lib/rollCallResult.js'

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

const isSenate = (id) => /^senate-/i.test(id || '')

/**
 * The line under the result of a tied Senate vote, or ''. The Vice President is
 * not one of the 100 votes counted. A tie still "Tied" here needs the official
 * record, so the pages link the line to it.
 */
export function tieLine({ id, result, tally }) {
  if (result === TIED) return 'The official record says whether the Vice President broke the tie.'
  // Only the Vice President can make a tied question succeed. A ruling of the
  // chair is the exception: it stands on a tie by itself.
  const broken = isSenate(id) && tally && tally.yea === tally.nay && resultKind(result) === 'passed' && result !== 'Ruling upheld'
  return broken ? 'The Vice President broke the tie.' : ''
}

/** Where a vote's result comes from, for the foot of its page. */
export function resultSource({ id, resultOfficial }) {
  return resultOfficial
    ? `The result is the one in the ${isSenate(id) ? 'Senate’s' : 'House Clerk’s'} official record.`
    : 'We have not read the official result of this vote yet, so we say only what the count proves.'
}

/** The same, for a list of votes from either chamber. */
export const RESULT_SOURCES = 'Results are the ones in the official records of the House and the Senate. Until we have read one, we say only what the count proves.'

/** The same in a few words, for the Markdown pages and the MCP server. */
export const resultBasis = ({ resultOfficial }) => (resultOfficial ? 'from the official record' : 'only what the tally proves')

/** A result in Markdown. The official record settles a Senate tie we cannot. */
export const resultMarkdown = ({ id, result }) => (result === TIED ? `${TIED} ([official record](${officialRollCallUrl(id)}))` : result || '')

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
