// Elections of the Speaker, small enough to count by hand. Names are spelled
// as the House Clerk prints them.
const PARTY = { R: 'Republican', D: 'Democrat', I: 'Independent' }
const person = (n, party, name = `Member ${n}`) => ({ id: `T${100000 + n}`, name, party: PARTY[party], state: 'TX', district: String(n), chamber: 'house' })

export const QUESTION = 'Election of the Speaker'
// roll_calls.official_result on every one of these votes, as Congress.gov's
// list sends it, also where nobody was elected. No page may print it.
export const OFFICIAL_WORD = 'Elected Speaker Name'
export const MISSING_COLUMN = { data: null, error: { code: '42703', message: 'column votes.candidate does not exist' } }

/** answers: [[who was named or a plain position, party of the member], ...] */
export function ballotRows(answers, rollCallId = 'house-119-1-2') {
  return answers.map(([answer, party], i) => {
    const plain = ['Present', 'Not Voting', 'Yea', 'Nay'].includes(answer)
    const member = person(i + 1, party)
    return {
      id: i + 1, politician_id: member.id, roll_call_id: rollCallId, voted_at: '2025-01-03', source_url: 'https://clerk.house.gov/Votes/20252', bill_id: null, bills: null,
      position: plain ? answer : 'Candidate', candidate: plain ? null : answer, politicians: member,
    }
  })
}

// 4 of 7 named votes: a majority of the votes by name, though not of the 9 listed.
export const ELECTED = ballotRows([
  ['Johnson (LA)', 'R'], ['Jeffries', 'D'], ['Johnson (LA)', 'R'], ['Emmer', 'R'], ['Johnson (LA)', 'I'], ['Jeffries', 'D'], ['Johnson (LA)', 'R'],
  ['Present', 'R'], ['Not Voting', 'D'],
])
// The most votes, and still nobody elected (January 3, 2023, first ballot).
export const NO_MAJORITY = ballotRows([
  ['Jeffries', 'D'], ['Jeffries', 'D'], ['Jeffries', 'D'], ['McCarthy', 'R'], ['McCarthy', 'R'], ['Biggs', 'R'],
])
// What every row said before the repair.
export const UNREPAIRED = ELECTED.map((r) => ({ ...r, position: 'Not Voting', candidate: null }))

/** A votes table without the new column: a read that names it fails, as in production before the migration. */
export const withoutColumn = (rows) => (call) => (
  call.ops.some(([op, columns]) => op === 'select' && /candidate/.test(columns))
    ? MISSING_COLUMN
    : { data: rows.map(({ candidate: _candidate, ...r }) => r), count: rows.length, error: null }
)
