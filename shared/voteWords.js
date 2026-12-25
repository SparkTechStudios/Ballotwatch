// Plain words for a roll-call page, shared by RollCallPage.jsx and the
// server-rendered copy (api/_lib/renderPage.js) so the two never disagree.

import { officialRollCallUrl, resultKind, TIED } from '../api/_lib/rollCallResult.js'
import { candidateLine, candidateOf, electedCandidate, MAJORITY_RULE } from './namedBallot.js'

const SAY = { Yea: 'Yes', Nay: 'No', Present: 'Present', 'Not Voting': 'Not voting', Candidate: 'For a candidate' }

/** "Yea" → "Yes". Unknown words (older votes) pass through. */
export const sayPosition = (position) => SAY[position] || position || ''

/**
 * One member's vote: the person they named, or the plain word. A vote whose
 * position is null was a ballot by name whose names are not on record.
 */
export const sayVote = (vote) => candidateOf(vote) || sayPosition(vote?.position) || 'Not recorded'

/** The same for a screen reader: "Voted for Johnson (LA)", "Voted Yes". */
export function votedWords(vote) {
  const name = candidateOf(vote)
  if (name) return `Voted for ${name}`
  return vote?.position ? `Voted ${sayPosition(vote.position)}` : 'Vote not recorded'
}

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

/**
 * Where a vote's result comes from, for the foot of its page. '' for an
 * election of the Speaker without names on record: there is no result.
 */
export function resultSource({ id, resultOfficial, ballot }) {
  if (ballot) return ballot.recorded ? 'We counted the result from the votes by name.' : ''
  return resultOfficial
    ? `The result is the one in the ${isSenate(id) ? 'Senate’s' : 'House Clerk’s'} official record.`
    : 'We have not read the official result of this vote yet, so we say only what the count proves.'
}

/** The same, for a list of votes from either chamber. */
export const RESULT_SOURCES = 'Results are the ones in the official records of the House and the Senate. Until we have read one, we say only what the count proves.'

/** The same in a few words, for the Markdown pages and the MCP server. */
export const resultBasis = ({ resultOfficial, ballot }) => (ballot ? 'counted from the votes by name' : resultOfficial ? 'from the official record' : 'only what the tally proves')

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

const partyWords = (rep, dem, ind) => [[rep, 'Republican'], [dem, 'Democrat'], [ind, 'independent']]
  .filter(([n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([n, name]) => plural(n, name)).join(', ')

/** "46 Republicans, 24 Democrats, 1 independent", biggest group first. */
export function partyLine(party, side) {
  if (!party) return ''
  return partyWords(party.rep?.[side] || 0, party.dem?.[side] || 0, party.ind?.[side] || 0)
}

/** "2 did not vote", "1 answered present, 2 did not vote", or ''. */
export function absentLine(tally) {
  return [
    tally?.present ? `${tally.present} answered present` : '',
    tally?.notVoting ? `${tally.notVoting} did not vote` : '',
  ].filter(Boolean).join(', ')
}

// ---------- the election of the Speaker (shared/namedBallot.js) ----------

/** Shown instead of a count while the names are not on record. */
export const UNNAMED_BALLOT = 'Members voted for a person by name. Those names are not in our record yet.'
export const UNNAMED_MEMBERS = 'The official record lists who each member named.'

/**
 * What a vote page shows for a ballot by name: the first two people large with
 * the parties behind them, everyone else in one line, why nobody won when
 * nobody did, and the names the filter offers.
 */
export function ballotView(ballot, votes) {
  const who = (candidate) => {
    const parties = (votes || []).filter((v) => candidateOf(v) === candidate).map((v) => kindOf(v.member?.party))
    // One member without a party on file, and the split cannot be counted.
    if (parties.includes(null)) return ''
    const n = (kind) => parties.filter((p) => p === kind).length
    return partyWords(n('rep'), n('dem'), n('ind'))
  }
  return {
    lead: ballot.candidates.slice(0, 2).map((c) => ({ ...c, who: who(c.candidate) })),
    // A line breaks between two people, never between a name and its count.
    rest: ballot.candidates.slice(2).map((c) => candidateLine([c]).replace(/ /g, '\u00A0')).join(', '),
    note: electedCandidate(ballot.candidates) ? '' : MAJORITY_RULE,
    names: ballot.candidates.map((c) => c.candidate),
  }
}
