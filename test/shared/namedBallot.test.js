// Value: protects=the count and the winner in an election of the Speaker, everywhere it is shown;
//   fails_when=most votes wins without a majority, Present or Not Voting count toward it, or an unrepaired "Not Voting" is repeated as fact;
//   why_new=shared/namedBallot.js is new; seam=a stand-in database client
import { describe, expect, it, vi } from 'vitest'
import {
  ballotVotes, candidateLine, candidateOf, countCandidates, isNamedBallot, namedBallotResult, readCandidateCount, shapeBallot, unnamedAbsences, withCandidate, withCandidateCounts, withholdUnnamed, withoutUnnamed,
} from '../../shared/namedBallot.js'
import { latestMemberStats } from '../../shared/latestMemberStats.js'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'
import { ballotRows, ELECTED, MISSING_COLUMN, NO_MAJORITY, QUESTION, UNREPAIRED } from '../fixtures/speaker.js'

const result = (rows) => namedBallotResult(countCandidates(rows))

describe('what a named ballot is', () => {
  it('is the election of the Speaker and nothing else', () => {
    expect(['Election of the Speaker', 'ELECTION OF SPEAKER'].every(isNamedBallot)).toBe(true)
    expect(['On Passage', 'On Motion to Adjourn', 'Call of the House', 'Declaring the office of Speaker vacant', 'On Motion to Table the Election of the Speaker', 'Election of the Speaker: Motion to Adjourn', '', null, undefined].some(isNamedBallot)).toBe(false)
  })

  it('reads a name only from a vote for a candidate', () => {
    expect(candidateOf({ position: 'Candidate', candidate: ' Johnson (LA) ' })).toBe('Johnson (LA)')
    expect(candidateOf({ position: 'Not Voting', candidate: 'Emmer' })).toBeNull()
    expect(candidateOf({ position: 'Candidate', candidate: '  ' })).toBeNull()
    expect(candidateOf({ position: 'Candidate' })).toBeNull()
    expect(candidateOf(null)).toBeNull()
  })
})

describe('the count and the result', () => {
  it('counts by person, most votes first and then by name', () => {
    expect(countCandidates(ELECTED)).toEqual([{ candidate: 'Johnson (LA)', votes: 4 }, { candidate: 'Jeffries', votes: 2 }, { candidate: 'Emmer', votes: 1 }])
    expect(candidateLine(countCandidates(ballotRows([['Zeldin', 'R'], ['Banks', 'R'], ['Garcia, Mike', 'R']])))).toBe('Banks 1, Garcia, Mike 1, Zeldin 1')
    expect(countCandidates(null)).toEqual([])
    expect(candidateLine(undefined)).toBe('')
  })

  it('elects with more than half of the votes for a person; Present and Not Voting do not count', () => {
    // 4 of 7 named; only 4 of the 9 members listed.
    expect(result(ELECTED)).toBe('Johnson (LA) elected')
    // January 7, 2023, 15th ballot: 216 of 428, with 6 present. 216 is not half of 434.
    expect(namedBallotResult([{ candidate: 'McCarthy', votes: 216 }, { candidate: 'Jeffries', votes: 212 }])).toBe('McCarthy elected')
    expect(namedBallotResult([{ candidate: 'Johnson (LA)', votes: 218 }, { candidate: 'Jeffries', votes: 215 }, { candidate: 'Emmer', votes: 1 }])).toBe('Johnson (LA) elected')
  })

  it('elects no one on most votes alone, on exactly half, or on a tie', () => {
    // January 3, 2023, first ballot. The Clerk's own result field says "Jeffries".
    expect(namedBallotResult([['Jeffries', 212], ['McCarthy', 203], ['Biggs', 10], ['Jordan', 6], ['Banks', 1], ['Donalds', 1], ['Zeldin', 1]].map(([candidate, votes]) => ({ candidate, votes })))).toBe('No one elected')
    expect(result(NO_MAJORITY)).toBe('No one elected')
    expect(namedBallotResult([{ candidate: 'A', votes: 2 }, { candidate: 'B', votes: 1 }, { candidate: 'C', votes: 1 }])).toBe('No one elected')
    expect(namedBallotResult([{ candidate: 'A', votes: 217 }, { candidate: 'B', votes: 217 }])).toBe('No one elected')
  })

  it('says nothing when no name is recorded', () => {
    expect(result(UNREPAIRED)).toBeNull()
    expect(namedBallotResult(null)).toBeNull()
  })
})

describe('one roll call', () => {
  it('knows whether its names are on record, and withholds "Not Voting" when they are not', () => {
    const ballot = shapeBallot(QUESTION, ELECTED)
    expect(ballot).toMatchObject({ recorded: true, present: 1, notVoting: 1 })
    expect(ballotVotes(ballot, ELECTED)).toBe(ELECTED)

    const old = shapeBallot(QUESTION, [...UNREPAIRED, ...ballotRows([['Present', 'D']])])
    expect(old).toMatchObject({ recorded: false, candidates: [] })
    expect(ballotVotes(old, [UNREPAIRED[0], { position: 'Present' }]).map((v) => v.position)).toEqual([null, 'Present'])
  })

  it('leaves every other vote alone', () => {
    expect(shapeBallot('On Passage', UNREPAIRED)).toBeNull()
    // A yes-or-no vote that only mentions the election.
    expect(shapeBallot('On Motion to Table the Election of the Speaker', ballotRows([['Yea', 'R'], ['Nay', 'D']]))).toBeNull()
    expect(ballotVotes(null, UNREPAIRED)).toBe(UNREPAIRED)
  })

  it('keeps fifteen ballots in one week apart', () => {
    const ballots = Array.from({ length: 15 }, (_, i) => ballotRows(i < 14 ? [['Jeffries', 'D'], ['McCarthy', 'R'], ['Biggs', 'R']] : [['Jeffries', 'D'], ['McCarthy', 'R'], ['McCarthy', 'R']], `house-118-1-${i + 2}`))
    expect(ballots.map((rows) => shapeBallot(QUESTION, rows)).map((b) => namedBallotResult(b.candidates))).toEqual([...Array(14).fill('No one elected'), 'McCarthy elected'])
  })
})

describe('database reads', () => {
  it('reads the votes again without the name when the column is missing, and only then', async () => {
    const read = vi.fn(async (extra) => (extra ? MISSING_COLUMN : { data: ['row'], error: null }))
    expect(await withCandidate(read)).toEqual({ data: ['row'], error: null })
    expect(read.mock.calls).toEqual([[', candidate'], ['']])

    const schemaCache = vi.fn(async (extra) => (extra ? { data: null, error: { code: 'PGRST204', message: 'schema cache' } } : { data: [], error: null }))
    expect((await withCandidate(schemaCache)).error).toBeNull()

    const down = vi.fn(async () => ({ data: null, error: { code: '57014', message: 'statement timeout' } }))
    expect((await withCandidate(down)).error.message).toBe('statement timeout')
    expect(down).toHaveBeenCalledTimes(1)
  })

  it('counts one ballot, gives an empty count before the names have a column, and fails when it cannot be read', async () => {
    const db = makeSupabaseMock()
    db.responses.votes = { data: ELECTED }
    expect(candidateLine(await readCandidateCount(db, 'house-119-1-2'))).toBe('Johnson (LA) 4, Jeffries 2, Emmer 1')
    db.responses.votes = MISSING_COLUMN
    expect(await readCandidateCount(db, 'house-119-1-2')).toEqual([])
    db.responses.votes = { data: null, error: { message: 'TypeError: fetch failed' } }
    await expect(readCandidateCount(db, 'house-119-1-2')).rejects.toThrow('fetch failed')
    // An error page can repeat the address that was asked for, and the column stands in it.
    db.responses.votes = { data: null, error: { message: '502 Bad Gateway: /rest/v1/votes?select=position,candidate&position=eq.Candidate' } }
    await expect(readCandidateCount(db, 'house-119-1-2')).rejects.toThrow('502')
    // In a list of a member's votes that ballot has no result then, and the list stays.
    expect(await withCandidateCounts(db, [{ id: 'house-119-1-2', question: QUESTION }])).toEqual([{ id: 'house-119-1-2', question: QUESTION, candidates: [] }])
  })

  it('adds the count to each election in a list of roll calls, and reads nothing for the others', async () => {
    const db = makeSupabaseMock()
    db.responses.votes = { data: ELECTED }
    const passage = { id: 'house-119-1-9', question: 'On Passage' }
    const [election, other] = await withCandidateCounts(db, [{ id: 'house-119-1-2', question: QUESTION }, passage])
    expect(candidateLine(election.candidates)).toBe('Johnson (LA) 4, Jeffries 2, Emmer 1')
    expect(other).toBe(passage)
    expect(db.ops('votes', 'eq').filter((o) => o[1] === 'roll_call_id')).toEqual([['eq', 'roll_call_id', 'house-119-1-2']])
    expect(await withCandidateCounts(db, null)).toEqual([])
  })

  it('withholds a member\'s "Not Voting" until the ballot has names, then takes it at its word', async () => {
    const db = makeSupabaseMock()
    const vote = (roll_call_id, position) => ({ politician_id: 'A000001', roll_call_id, position })
    const mine = [vote('house-119-1-2', 'Not Voting'), vote('house-119-1-9', 'Not Voting'), vote('house-119-1-3', 'Yea')]
    const question = (v) => (v.roll_call_id === 'house-119-1-2' ? QUESTION : 'On Passage')
    const shown = async () => (await withholdUnnamed(db, mine, question)).map((v) => v.position)

    db.responses.votes = { data: [] }
    expect(await shown()).toEqual([null, 'Not Voting', 'Yea'])
    db.responses.votes = { data: null, error: { message: 'down' } }
    expect(await shown()).toEqual([null, 'Not Voting', 'Yea'])
    const named = { politician_id: 'A000009', position: 'Candidate' }
    db.responses.votes = { data: [named, { politician_id: 'A000001', position: 'Not Voting' }] }
    expect(await shown()).toEqual(['Not Voting', 'Not Voting', 'Yea'])
    // `mine` was read just before the names came in: the ballot now has this member's name.
    db.responses.votes = { data: [named, { politician_id: 'A000001', position: 'Candidate' }] }
    expect(await shown()).toEqual([null, 'Not Voting', 'Yea'])

    // Nothing is read for a member with no such row.
    db.reset()
    await withholdUnnamed(db, mine.slice(1), question)
    expect(db.calls).toHaveLength(0)
  })
})

describe('a missed vote that was none', () => {
  const NOW = new Date('2026-12-25T12:00:00Z')
  const BALLOT = 'house-119-1-2'
  const row = (politician_id, roll_call_id, position) => ({ politician_id, roll_call_id, position, voted_at: '2025-01-03' })
  const db = makeSupabaseMock()
  const seed = (votes) => {
    db.reset()
    db.responses.roll_calls = tableOf([{ id: BALLOT, question: QUESTION }, { id: 'house-118-1-2', question: QUESTION }, { id: 'house-119-1-4', question: 'On Passage' }, { id: 'house-119-1-5', question: "On the election of a chair, the Speaker's ruling" }])
    db.responses.votes = tableOf(votes)
    db.responses.member_stats = tableOf([{ politician_id: 'A000001', congress: 119, total_votes: 10, yea_count: 7, not_voting_count: 3 }])
  }
  const UNREPAIRED_ROWS = [row('A000001', BALLOT, 'Not Voting'), row('A000002', BALLOT, 'Not Voting'), row('A000001', 'house-119-1-4', 'Not Voting'), row('A000001', 'house-119-1-5', 'Not Voting'), row('A000001', 'house-118-1-2', 'Not Voting'), row('A000002', 'house-118-1-2', 'Candidate')]

  it('is found for one member or for everyone, only on a ballot without names', async () => {
    seed(UNREPAIRED_ROWS)
    expect(await unnamedAbsences(db, 'A000001')).toEqual([expect.objectContaining({ politician_id: 'A000001', roll_call_id: BALLOT })])
    expect((await unnamedAbsences(db)).map((a) => a.politician_id)).toEqual(['A000001', 'A000002'])
    seed([...UNREPAIRED_ROWS, row('A000003', BALLOT, 'Candidate')])
    expect(await unnamedAbsences(db)).toEqual([])
  })

  it('is taken out of that Congress\'s totals, with a note, and out of no other', () => {
    const stats = { congress: 119, total_votes: 10, yea_count: 7, not_voting_count: 3 }
    expect(withoutUnnamed(stats, [{ roll_call_id: BALLOT }])).toEqual({ ...stats, total_votes: 9, not_voting_count: 2, note: expect.stringMatching(/^Not counted here: 1 election of the Speaker\./) })
    expect(withoutUnnamed({ ...stats, congress: 118 }, [{ roll_call_id: BALLOT }])).toEqual({ ...stats, congress: 118 })
    expect(withoutUnnamed(stats, [])).toBe(stats)
    // Never below zero, should the totals be right already.
    expect(withoutUnnamed({ ...stats, not_voting_count: 0 }, [{ roll_call_id: BALLOT }])).toMatchObject({ total_votes: 10, not_voting_count: 0 })
    expect(withoutUnnamed(null, [{ roll_call_id: BALLOT }])).toBeNull()
  })

  it('is out of every member total the pages read; a failed look is a failed read', async () => {
    const read = () => latestMemberStats(db, 'A000001', 'congress, total_votes, not_voting_count', NOW)
    seed(UNREPAIRED_ROWS)
    expect((await read()).data).toMatchObject({ total_votes: 9, not_voting_count: 2 })
    seed([...UNREPAIRED_ROWS, row('A000003', BALLOT, 'Candidate')])
    expect((await read()).data).toMatchObject({ total_votes: 10, not_voting_count: 3 })
    expect((await read()).data).not.toHaveProperty('note')

    db.responses.roll_calls = { data: null, error: { message: 'connection lost' } }
    expect(await read()).toMatchObject({ data: null, error: { message: 'roll_calls: connection lost' } })
    // Nothing to look up for a member who missed nothing.
    db.responses.member_stats = tableOf([{ politician_id: 'A000001', congress: 119, total_votes: 10, not_voting_count: 0 }])
    expect((await read()).data).toMatchObject({ total_votes: 10 })
  })

  it('is not counted when the names come in between the two reads', async () => {
    // The totals are read, then the repair happens: names and totals, together.
    const totals = (not_voting_count) => tableOf([{ politician_id: 'A000001', congress: 119, total_votes: 10, not_voting_count }])
    seed(UNREPAIRED_ROWS)
    let reads = 0
    db.responses.member_stats = (c) => {
      const answer = totals(reads++ ? 2 : 3)
      db.responses.votes = tableOf([row('A000001', BALLOT, 'Candidate'), row('A000002', BALLOT, 'Candidate')])
      return typeof answer === 'function' ? answer(c) : answer
    }
    expect((await latestMemberStats(db, 'A000001', 'congress, total_votes, not_voting_count', NOW)).data).toMatchObject({ total_votes: 10, not_voting_count: 2 })
    expect(reads).toBe(2)
  })

  it('is withheld from a list that came without its questions, and a failed look throws', async () => {
    seed(UNREPAIRED_ROWS)
    const mine = UNREPAIRED_ROWS.filter((v) => v.politician_id === 'A000001')
    expect((await withholdUnnamed(db, mine)).map((v) => v.position)).toEqual([null, 'Not Voting', 'Not Voting', 'Not Voting'])
    db.responses.roll_calls = { data: null, error: { message: 'connection lost' } }
    await expect(withholdUnnamed(db, mine)).rejects.toThrow('roll_calls: connection lost')
    expect(await withholdUnnamed(db, [row('A000001', BALLOT, 'Yea')])).toHaveLength(1)
  })
})
