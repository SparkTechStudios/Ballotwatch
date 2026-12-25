// Value: protects=the plain words on a roll-call page (Yes/No, the headline, the party line, who did not vote) being the same in React and on the server;
//   fails_when=an independent is counted as a Democrat or Republican, a cloture vote hides its question, or a zero side prints a party;
//   why_new=shared/voteWords.js is new; seam=none
import { describe, expect, it } from 'vitest'
import { absentLine, ballotView, partyLine, partySplit, resultBasis, resultMarkdown, resultSource, sayPosition, sayVote, tieLine, votedWords, voteHeadline } from '../../shared/voteWords.js'
import { namedBallotResult, shapeBallot } from '../../shared/namedBallot.js'
import { resultKind } from '../../api/_lib/rollCallResult.js'
import { ballotRows, ELECTED, NO_MAJORITY, QUESTION, UNREPAIRED } from '../fixtures/speaker.js'

describe('voteWords', () => {
  it('says official positions in everyday words and passes unknown ones through', () => {
    expect(['Yea', 'Nay', 'Present', 'Not Voting', 'Guilty'].map(sayPosition)).toEqual(['Yes', 'No', 'Present', 'Not voting', 'Guilty'])
  })

  it('leads with a short bill title and always keeps the question', () => {
    expect(voteHeadline({ question: 'On the Motion', bill: { title: 'Protect College Sports Act of 2026' } }))
      .toEqual({ title: 'Protect College Sports Act of 2026', billLeads: true, asked: 'On the Motion' })
    expect(voteHeadline({ question: 'On Passage', bill: { title: 'A bill '.repeat(20) } })).toMatchObject({ title: 'On Passage', billLeads: false })
    expect(voteHeadline({ question: null, bill: null }).title).toBe('Recorded vote')
  })

  it('counts an independent as an independent, whatever the stored split says', () => {
    const stored = { dem: { yea: 2, nay: 0 }, rep: { yea: 0, nay: 1 }, ind: { yea: 0, nay: 0 } }
    const votes = [['Democrat', 'Yea'], ['Independent', 'Yea'], ['Republican', 'Nay'], ['Democrat', 'Not Voting']].map(([party, position]) => ({ position, member: { party } }))
    const tally = { yea: 2, nay: 1 }
    expect(partyLine(partySplit(votes, stored, tally), 'yea')).toBe('1 Democrat, 1 independent')
    expect(partyLine(partySplit(votes, stored, tally), 'nay')).toBe('1 Republican')
    // A page that holds only some of the votes must not contradict its own count.
    expect(partyLine(partySplit(votes.slice(1), stored, tally), 'yea')).toBe('2 Democrats')
    expect(partyLine(partySplit([], stored, tally), 'yea')).toBe('2 Democrats')
    expect(partyLine(null, 'yea')).toBe('')
    // Nor does it call somebody an independent because their party is missing.
    const unknown = [{ position: 'Yea', member: { party: null } }]
    const one = { dem: { yea: 1, nay: 0 }, rep: { yea: 0, nay: 0 }, ind: { yea: 0, nay: 0 } }
    expect(partyLine(partySplit(unknown, one, { yea: 1, nay: 0 }), 'yea')).toBe('1 Democrat')
    expect(partySplit(unknown, null, { yea: 1, nay: 0 })).toBeNull()
  })

  it('names who did not take a side', () => {
    expect(absentLine({ present: 1, notVoting: 2 })).toBe('1 answered present, 2 did not vote')
    expect(absentLine({ present: 0, notVoting: 0 })).toBe('')
  })

  it('says who a member named for Speaker, and never "Not voting" for a vote it does not have', () => {
    const named = { position: 'Candidate', candidate: 'Johnson (LA)' }
    expect([sayVote(named), votedWords(named)]).toEqual(['Johnson (LA)', 'Voted for Johnson (LA)'])
    expect([sayVote({ position: 'Yea' }), votedWords({ position: 'Yea' })]).toEqual(['Yes', 'Voted Yes'])
    expect([sayVote({ position: null }), votedWords({ position: null })]).toEqual(['Not recorded', 'Vote not recorded'])
    // The name could not be read.
    expect(sayVote({ position: 'Candidate' })).toBe('For a candidate')
  })

  it('shows a ballot by name: two people large with their parties, the rest in a line, and why nobody won', () => {
    expect(ballotView(shapeBallot(QUESTION, ELECTED), ELECTED.map((r) => ({ ...r, member: r.politicians })))).toEqual({
      lead: [{ candidate: 'Johnson (LA)', votes: 4, who: '3 Republicans, 1 independent' }, { candidate: 'Jeffries', votes: 2, who: '2 Democrats' }],
      rest: 'Emmer\u00A01', note: '', names: ['Johnson (LA)', 'Jeffries', 'Emmer'],
    })
    const none = ballotView(shapeBallot(QUESTION, NO_MAJORITY), NO_MAJORITY.map((r) => ({ ...r, member: { ...r.politicians, party: null } })))
    expect(none.note).toBe('A Speaker needs more than half of the votes cast for a person by name.')
    // On a phone the line breaks between two people, never between a name and its count.
    const many = shapeBallot(QUESTION, ballotRows([['Jeffries', 'D'], ['Jeffries', 'D'], ['McCarthy', 'R'], ['McCarthy', 'R'], ['Garcia, Mike', 'R'], ['Zeldin', 'R']]))
    expect(ballotView(many, []).rest).toBe('Garcia,\u00A0Mike\u00A01, Zeldin\u00A01')
    // A member without a party on file: no split rather than a wrong one.
    expect(none.lead.map((c) => c.who)).toEqual(['', ''])
  })

  it('says where the result of an election comes from, and never "what the count proves" of one it does not give', () => {
    const says = (rows) => {
      const ballot = shapeBallot(QUESTION, rows)
      const vote = { id: 'house-119-1-2', tally: null, ballot, result: namedBallotResult(ballot.candidates), resultOfficial: false }
      return [resultMarkdown(vote), resultSource(vote), vote.result && resultBasis(vote), tieLine(vote)]
    }
    const counted = ['We counted the result from the votes by name.', 'counted from the votes by name', '']
    expect(says(ELECTED)).toEqual(['Johnson (LA) elected', ...counted])
    expect(says(NO_MAJORITY)).toEqual(['No one elected', ...counted])
    expect(says(UNREPAIRED)).toEqual(['', '', null, ''])
  })

  it('colours "elected" as won and "No one elected" as lost', () => {
    expect(['Johnson (LA) elected', 'No one elected', null].map(resultKind)).toEqual(['passed', 'failed', null])
  })
})
