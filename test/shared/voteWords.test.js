// Value: protects=the plain words on a roll-call page (Yes/No, the headline, the party line, who did not vote) being the same in React and on the server;
//   fails_when=an independent is counted as a Democrat or Republican, a cloture vote hides its question, or a zero side prints a party;
//   why_new=shared/voteWords.js is new; seam=none
import { describe, expect, it } from 'vitest'
import { absentLine, partyLine, partySplit, sayPosition, voteHeadline } from '../../shared/voteWords.js'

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
})
