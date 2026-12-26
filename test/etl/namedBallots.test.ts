// Value: protects=an election of the Speaker loading with the name each member called out, whole or not at all;
//   fails_when=an answer we do not know becomes "Not Voting" again, or a ballot loads that lacks a voter or does not add up;
//   why_new=the importer knew four answers and guessed the rest; seam=none, the transform is pure
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { voteBatches } from '../../etl/load'
import { getTransformStats, transformVoteData, validateTransformedData } from '../../etl/transform'
import { logger, normalizeMemberVote } from '../../etl/utils'
// @ts-ignore -- untyped JS module
import { candidateLine, countCandidates, namedBallotResult } from '../../shared/namedBallot.js'
import { rollCall } from './speakerRollCall'

const config = { congressApiKey: 'k', supabaseUrl: 'https://x.supabase.co', supabaseServiceKey: 's', daysBack: 7, dryRun: false } as never
const SPEAKER = 'Election of the Speaker'

beforeEach(() => { vi.spyOn(logger, 'error').mockImplementation(() => {}); vi.spyOn(logger, 'warn').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('one answer', () => {
  it('keeps the name as the Clerk spells it, on the election of the Speaker only', () => {
    expect(normalizeMemberVote(' Johnson (LA) ', SPEAKER)).toEqual({ position: 'Candidate', candidate: 'Johnson (LA)' })
    expect(normalizeMemberVote('Garcia, Mike', SPEAKER)).toEqual({ position: 'Candidate', candidate: 'Garcia, Mike' })
  })

  it.each([['Aye', 'Yea'], ['No', 'Nay'], ['Present', 'Present'], ['P', 'Present'], ['Not Voting', 'Not Voting'], ['NV', 'Not Voting'], ['Absent', 'Not Voting']])(
    'reads "%s" as %s on every question', (raw, position) => {
      for (const question of [SPEAKER, 'On Passage']) expect(normalizeMemberVote(raw, question)).toEqual({ position, candidate: null })
    })

  it.each([['Johnson (LA)', 'On Passage'], ['Johnson (LA)', null], ['Paired', undefined], ['', 'On Passage'], ['', SPEAKER], ['  ', SPEAKER], [undefined, SPEAKER], [null, 'On Passage']])(
    'does not know %j on %j, and never calls that "Not Voting"', (raw, question) => {
      expect(normalizeMemberVote(raw, question)).toBeNull()
    })
})

describe('a week of ballots', () => {
  // January 2023: fifteen ballots, several a day, the last one with a majority.
  const ballots = Array.from({ length: 15 }, (_, i) => rollCall(i + 2, i < 14 ? ['McCarthy', 'Jeffries', 'Biggs', 'Jeffries', 'Not Voting'] : ['McCarthy', 'Jeffries', 'McCarthy', 'Jeffries', 'McCarthy']))

  it('loads each ballot on its own, with its own count and result', () => {
    const data = transformVoteData([...ballots, rollCall(17, ['Yea', 'Nay', 'Yea', 'Nay', 'Present'], { question: 'On Motion to Adjourn' })], config)
    expect(data.refused).toEqual([])
    expect(validateTransformedData(data)).toEqual([])
    expect(data.votes).toHaveLength(16 * 5)
    const counts = Array.from({ length: 15 }, (_, i) => countCandidates(data.votes.filter((v) => v.roll_call_id === `house-118-1-${i + 2}`)))
    expect(candidateLine(counts[0])).toBe('Jeffries 2, Biggs 1, McCarthy 1')
    expect(counts.map(namedBallotResult)).toEqual([...Array(14).fill('No one elected'), 'McCarthy elected'])
    expect(data.votes.filter((v) => v.roll_call_id === 'house-118-1-17').every((v) => v.candidate === null)).toBe(true)
    expect(getTransformStats(data).votesByPosition).toEqual({ Yea: 2, Nay: 2, Present: 1, 'Not Voting': 14, Candidate: 61 })
  })

  it('refuses a candidate without the position, and the position without a candidate', () => {
    const data = transformVoteData([ballots[0]], config)
    data.votes[0].candidate = null
    data.votes[4].candidate = 'Emmer'
    expect(validateTransformedData(data)).toHaveLength(2)
    expect(validateTransformedData(data)[0]).toMatch(/T100000 on house-118-1-2: a candidate goes with position Candidate/)
  })

  it('goes out one ballot per statement', () => {
    const data = transformVoteData([rollCall(2, Array.from({ length: 434 }, (_, i) => (i % 2 ? 'Jeffries' : 'McCarthy'))), rollCall(3, Array(250).fill('Yea'), { question: 'On Passage' })], config)
    expect(voteBatches(data.votes).map((b) => [b.length, new Set(b.map((v) => v.roll_call_id)).size])).toEqual([[100, 1], [100, 1], [50, 1], [434, 1]])
  })
})

describe('two candidates with one surname', () => {
  const answers = ['Johnson (LA)', 'Johnson (SD)', 'Johnson (LA)', 'Jeffries', 'Johnson (SD)']

  it('are two people, and a majority for the surname elects neither', () => {
    const { votes, refused } = transformVoteData([rollCall(2, answers)], config)
    expect(refused).toEqual([])
    const counts = countCandidates(votes)
    expect(candidateLine(counts)).toBe('Johnson (LA) 2, Johnson (SD) 2, Jeffries 1')
    expect(namedBallotResult(counts)).toBe('No one elected')
  })

  it('are not stored when the source counts them as one', () => {
    const { votes, refused } = transformVoteData([rollCall(2, answers, { answerTotals: { Johnson: 4, Jeffries: 1 } })], config)
    expect(votes).toEqual([])
    expect(refused).toEqual([expect.stringContaining('Johnson: total 4, listed 0; Johnson (LA): total 0, listed 2; Johnson (SD): total 0, listed 2')])
  })
})

describe('a House roll call that was not read right is not stored at all', () => {
  const ballot = ['Johnson (LA)', 'Jeffries', 'Johnson (LA)', 'Jeffries', 'Johnson (LA)']
  const withMember = (i: number, change: object, answers = ballot, options = {}) => {
    const call = rollCall(2, answers, options) as any
    call.memberVotes[i] = { ...call.memberVotes[i], ...change, member: { ...call.memberVotes[i].member, ...(change as any).member } }
    return call
  }

  it.each([
    ['a voter without a state', withMember(4, { member: { state: '' } }), 'Member 4 (T100004) cannot be placed (state "")'],
    ['a voter without an id', withMember(4, { member: { bioguideId: '' } }), 'Member 4 (no Bioguide ID) cannot be placed'],
    ['an empty answer', withMember(1, { votePosition: '' }), 'Member 1 (T100001) has the answer "", which we do not know'],
    ['no answer', withMember(1, { votePosition: undefined }), 'Member 1 (T100001) has the answer "", which we do not know'],
    ['names, but no question', rollCall(2, ballot, { question: '' }), 'has the answer "Johnson (LA)", which we do not know, and the question is missing'],
    ['one voter fewer than the official count', rollCall(2, ballot, { answerTotals: { 'Johnson (LA)': 4, Jeffries: 2, Present: 0, 'Not Voting': 0 } }), 'do not add up to the official totals (Johnson (LA): total 4, listed 3)'],
    ['an absence the official count does not have', rollCall(2, [...ballot, 'Not Voting'], { answerTotals: { 'Johnson (LA)': 3, Jeffries: 2 } }), 'Not Voting: total 0, listed 1'],
    ['no official count', rollCall(2, ballot, { answerTotals: undefined }), 'there are no official totals to check it against'],
    ['answers that add up but belong to other members', rollCall(2, ballot, { officialAnswers: { T100000: 'Johnson (LA)', T100001: 'Johnson (LA)', T100002: 'Jeffries', T100003: 'Jeffries', T100004: 'Johnson (LA)' } }), 'T100001 has the answer "Jeffries", but "Johnson (LA)" in the House Clerk\'s record'],
    ['a member in place of another', rollCall(2, ballot, { officialAnswers: { T100000: 'Johnson (LA)', T100001: 'Jeffries', T100002: 'Johnson (LA)', T100003: 'Jeffries', T100009: 'Johnson (LA)' } }), 'T100009 has the answer "", but "Johnson (LA)"'],
    ['no members at all', rollCall(2, [], { answerTotals: { 'Johnson (LA)': 3, Jeffries: 2 } }), 'do not add up to the official totals (Johnson (LA): total 3, listed 0'],
    ['two answers from one member', withMember(1, { member: { bioguideId: 'T100000' } }), 'is listed with two answers, "Johnson (LA)" and "Jeffries"'],
    ['a date that cannot be read', rollCall(2, ballot, { date: 'soon' }), 'its date cannot be read'],
    ['a new word on an ordinary vote', rollCall(2, ['Yea', 'Nay', 'Paired'], { question: 'On Passage' }), 'Member 2 (T100002) has the answer "Paired", which we do not know'],
    ['an empty answer on an ordinary vote', rollCall(2, ['Yea', 'Nay', ''], { question: 'On Passage' }), 'Member 2 (T100002) has the answer "", which we do not know'],
  ])('%s', (_name, bad, why) => {
    const data = transformVoteData([bad, rollCall(3, ['Yea', 'Nay'], { question: 'On Passage' })], config)
    expect(data.refused).toEqual([expect.stringMatching(/^house-118-1-2 was not stored|^House roll call 2 was not stored/)])
    expect(data.refused![0]).toContain(why)
    expect(data.refused![0]).toContain('The next run tries again.')
    expect(logger.error).toHaveBeenCalledWith(data.refused![0])
    // Not a row of it, and nobody is called absent. The next roll call loads as always.
    expect([...data.rollCalls.keys()]).toEqual(['house-118-1-3'])
    expect(data.votes.map((v) => [v.roll_call_id, v.position])).toEqual([['house-118-1-3', 'Yea'], ['house-118-1-3', 'Nay']])
    expect(data.politicians.size).toBe(2)
  })

  it('a member listed twice with the same answer is one vote, as the official count has it', () => {
    // Congress.gov lists one member twice on several ballots of 2023.
    const call = rollCall(2, ballot, { answerTotals: { 'Johnson (LA)': 3, Jeffries: 2, Present: 0, 'Not Voting': 0 } }) as any
    call.memberVotes.push(call.memberVotes[0])
    const { votes, refused } = transformVoteData([call], config)
    expect(refused).toEqual([])
    expect(votes).toHaveLength(5)
  })
})
