import { readFileSync } from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { deriveResult, officialRollCallUrl, resultKind, TIED } from '../../api/_lib/rollCallResult.js'
import { resultBasis, resultMarkdown, resultSource, tieLine } from '../../shared/voteWords.js'
import { SENATE_RESULTS } from '../../shared/senateResults.generated.js'
import { jsFile, letters, readList, swiftFile, vicePresidentVotedYes } from '../../scripts/build-senate-results.mjs'

const official = JSON.parse(readFileSync('test/fixtures/senateVotes119.json', 'utf8'))
const at = (text) => {
  const [, session, roll, yea, nay] = /^(\d)-(\d+) (\d+)-(\d+)$/.exec(text)
  return { id: `senate-119-${session}-${roll}`, yea: Number(yea), nay: Number(nay) }
}
const votes = [
  ...official.votes.flatMap(([result, question, list]) => list.split(', ').map((v) => ({ ...at(v), result, question, description: null }))),
  ...official.storedWithoutQuestion.map(([result, v, description]) => ({ ...at(v), result, question: null, description })),
]
const word = (v) => deriveResult(v.question, v.yea, v.nay, 'Senate', v.description, v.id)
const succeeded = (v) => !['Rejected', 'Not Sustained'].includes(v.result)
const byId = (id) => votes.find((v) => v.id === id)

// The site's two words for each question the Senate asks.
const MOTION = ['Motion agreed to', 'Motion rejected'], CLOTURE = ['Cloture invoked', 'Cloture rejected'], MEASURE = ['Passed', 'Failed']
const WORDS = {
  'On the Cloture Motion': CLOTURE, 'On Cloture on the Motion to Proceed': CLOTURE,
  'On the Nomination': ['Confirmed', 'Rejected'],
  'On Passage of the Bill': MEASURE, 'On the Resolution': MEASURE, 'On the Joint Resolution': MEASURE, 'On the Concurrent Resolution': MEASURE,
  'On the Motion': MOTION, 'On the Motion to Proceed': MOTION, 'On the Motion to Table': MOTION, 'On the Motion to Discharge': MOTION,
  'On the Motion to Recommit': MOTION, 'On the Motion to Reconsider': MOTION, 'On the Motion to Adjourn': MOTION,
  'On the Point of Order': ['Point of order upheld', 'Point of order rejected'],
  'On the Decision of the Chair': ['Ruling upheld', 'Ruling overturned'],
  'On Overriding the Veto': ['Veto overridden', 'Veto sustained'],
}
const wordsFor = ({ question, description }) => WORDS[question]
  || (/^Motion to Invoke Cloture/.test(description) ? CLOTURE
    : /^(\w+ )?Motion to/.test(description) ? MOTION   // "Baldwin Motion to Table ..."
      : /Decision of the Chair/.test(description) ? WORDS['On the Decision of the Chair']
        : ['Amendment agreed to', 'Amendment rejected'])

describe('Senate results come from the official record', () => {
  it('agrees with the Senate on all 999 roll calls of the 119th Congress', () => {
    expect(votes).toHaveLength(999)
    expect(new Set(votes.map((v) => v.id)).size).toBe(999)
    const wrong = votes.filter((v) => resultKind(word(v)) !== (succeeded(v) ? 'passed' : 'failed'))
    expect(wrong).toEqual([])
  })

  it('says each one in the site\'s words for that kind of question, also where no question is stored', () => {
    for (const v of votes) {
      const [yes, no] = wordsFor(v)
      const lostOnTie = !succeeded(v) && no === 'Failed' && v.yea === v.nay
      expect([v.id, word(v)]).toEqual([v.id, succeeded(v) ? yes : lostOnTie ? 'Failed on a tie' : no])
    }
  })

  it.each([
    ['senate-119-1-15', 'Confirmed'],            // Hegseth, 50-50
    ['senate-119-1-372', 'Passed'],              // H.R. 1, 50-50
    ['senate-119-1-535', 'Failed'],              // H.R. 5371, 55-45, needed 60
    ['senate-119-1-370', 'Amendment agreed to'], // 50-50
    ['senate-119-1-342', 'Motion rejected'],     // a budget waiver, 56-44
    ['senate-119-1-564', 'Amendment rejected'],  // 51-46, needed 60
    ['senate-119-1-633', 'Cloture rejected'],    // 43-37 on a resolution about nominations
    ['senate-119-2-73', 'Cloture rejected'],     // 53-47 on an amendment
    ['senate-119-2-9', 'Point of order upheld'], // 50-50, against S.J.Res. 98
  ])('%s: %s', (id, expected) => expect(word(byId(id))).toBe(expected))

  it('names the Vice President on the eight ties the Senate says were broken, and on no other vote', () => {
    const broken = votes.filter((v) => tieLine({ ...v, tally: v, result: word(v) }) === 'The Vice President broke the tie.').map((v) => v.id)
    expect(broken.sort()).toEqual([
      'senate-119-1-15', 'senate-119-1-226', 'senate-119-1-370', 'senate-119-1-371', 'senate-119-1-372', 'senate-119-1-391', 'senate-119-1-392',
      'senate-119-2-9',
    ])
    expect(votes.filter((v) => v.yea === v.nay)).toHaveLength(18)
    // Only next to a tie: never beside a count that does not show one.
    expect(tieLine({ id: 'senate-119-1-15', result: 'Confirmed', tally: { yea: 51, nay: 50 } })).toBe('')
  })
})

describe('a Senate vote newer than the lists says only what its count proves', () => {
  const result = (question, yea, nay, description = null) => deriveResult(question, yea, nay, 'Senate', description, 'senate-119-2-4999')

  it('more no than yes: it failed', () => {
    expect(result('On Passage of the Bill', 40, 58)).toBe('Failed')
    expect(result('On the Cloture Motion', 48, 52, 'Motion to Invoke Cloture: Jane Doe to be Under Secretary of State')).toBe('Cloture rejected')
    expect(result(null, 46, 52, 'Paul Amdt. No. 7001; To strike a section.')).toBe('Amendment rejected')
  })

  it('a yes majority on a nomination, or on a motion about one: it succeeded', () => {
    expect(result('On the Nomination', 51, 47, 'Confirmation: Jane Doe, of Ohio, to be United States Attorney')).toBe('Confirmed')
    expect(result('On the Cloture Motion', 51, 47, 'Motion to Invoke Cloture: Jane Doe to be Under Secretary of State')).toBe('Cloture invoked')
    expect(result('On the Cloture Motion', 51, 44, 'Motion to Invoke Cloture: En Bloc Nominations Provided for Under the Provisions of S.Res. 979')).toBe('Cloture invoked')
    expect(result('On the Motion to Proceed', 51, 47, 'Motion to Proceed to Executive Session to Consider the Nomination of Jane Doe')).toBe('Motion agreed to')
  })

  it('60 yes: it succeeded, or two-thirds where that is the rule', () => {
    expect(result('On the Cloture Motion', 60, 40, 'Motion to Invoke Cloture: S. 1; A bill to do something.')).toBe('Cloture invoked')
    expect(result('On Passage of the Bill', 60, 39)).toBe('Passed')
    expect(result('On Overriding the Veto', 62, 37)).toBe('Veto sustained')
    expect(result('On Overriding the Veto', 67, 33)).toBe('Veto overridden')
    expect(result('On the Resolution of Ratification', 61, 38)).toBe('Not ratified')
    expect(result('On the Joint Resolution', 62, 38, 'S.J.Res. 1; A joint resolution proposing an amendment to the Constitution of the United States.')).toBe('Failed')
    expect(result('On the Motion', 61, 35, 'Coburn Motion to Suspend Rule XXII Re: Coburn Amdt. No. 4493; To do something.')).toBe('Motion rejected')
    expect(result('On the Motion to Suspend the Rules', 61, 39)).toBe('Motion rejected')
    expect(result('On the Motion to Suspend the Rules', 68, 32)).toBe('Motion agreed to')
    // A bill that suspends something is not a motion to suspend the rules.
    expect(result('On Passage of the Bill', 62, 38, 'S. 2; A bill to suspend the tax on fuel.')).toBe('Passed')
  })

  it('a tie is "Tied", with the official record to settle it', () => {
    for (const q of ['On the Nomination', 'On Passage of the Bill', 'On the Motion to Proceed', 'On the Cloture Motion', null]) expect(result(q, 50, 50)).toBe(TIED)
    const vote = { id: 'senate-119-2-4999', result: TIED, tally: { yea: 50, nay: 50 } }
    expect(resultKind(TIED)).toBeNull()
    expect(tieLine(vote)).toBe('The official record says whether the Vice President broke the tie.')
    expect(resultMarkdown(vote)).toBe(`Tied ([official record](${officialRollCallUrl(vote.id)}))`)
  })

  it('a yes majority under 60 that may have needed 60: no word', () => {
    expect(result('On Passage of the Bill', 55, 45)).toBeNull()
    expect(result('On the Motion to Proceed', 52, 48, 'Motion to Proceed to S. 940; A bill to do something.')).toBeNull()
    expect(result(null, 53, 43, 'Scott (FL) Amdt. No. 3535; To require Senate confirmation of an inspector general.')).toBeNull()
    expect(result(null, 56, 44, 'Motion to Waive Section 313(b)(1)(D) of the CBA Re: Cornyn Amdt. No. 2705; To reduce something.')).toBeNull()
    expect(result('On the Cloture Motion', 55, 45, 'Motion to Invoke Cloture: S. Res. 520; An executive resolution authorizing the en bloc consideration of certain nominations.')).toBeNull()
    // The same resolution with a comma: its number comes first, so it is no nomination.
    expect(result('On the Cloture Motion', 53, 47, 'Motion to Invoke Cloture: S. Res. 520, a resolution authorizing en bloc consideration of nominations')).toBeNull()
    // Whether a ruling stands, or which way a point of order was put, is not in the count.
    expect(result('On the Decision of the Chair', 45, 53)).toBeNull()
    expect(result('On the Point of Order', 62, 30)).toBeNull()
  })

  it('never contradicts the official result of a vote we do have, once the lists are out of the picture', () => {
    const proven = votes.map((v) => [v, deriveResult(v.question, v.yea, v.nay, 'Senate', v.description)]).filter(([, w]) => resultKind(w))
    expect(proven.length).toBeGreaterThan(500)
    expect(proven.filter(([v, w]) => resultKind(w) !== (succeeded(v) ? 'passed' : 'failed'))).toEqual([])
  })
})

it('says where each result comes from', () => {
  expect(resultSource('senate-119-1-15')).toBe('The result is the one in the Senate’s official record.')
  expect(resultSource('senate-119-2-4999')).toMatch(/^We have not read the Senate’s official result for this vote yet/)
  expect(resultSource('house-119-1-145')).toBe('We work out the result from the vote count and what the vote decided.')
  expect(['senate-119-1-15', 'senate-119-2-4999', 'house-119-1-145'].map(resultBasis)).toEqual(['from the official Senate record', 'only what the tally proves', 'derived from tally and question'])
})

describe('scripts/build-senate-results.mjs', () => {
  const vote = (n, result, yeas = 60, nays = 40) => `<vote><vote_number>${String(n).padStart(5, '0')}</vote_number><result>${result}</result><vote_tally><yeas>${yeas}</yeas><nays>${nays}</nays></vote_tally></vote>`
  const list = (session, ...body) => `<vote_summary><congress>119</congress><session>${session}</session><votes>${body.join('')}</votes></vote_summary>`

  it('writes one letter per roll call and asks who broke only the ties that succeeded', async () => {
    const enBloc = '<vote><vote_number>00005</vote_number><en_bloc><matter><result>Confirmed</result></matter><matter><result>Confirmed</result></matter></en_bloc><vote_tally><yeas>53</yeas><nays>43</nays></vote_tally></vote>'
    const xml = list(1, enBloc, vote(4, 'Rejected', 50, 50), vote(3, 'Agreed to', 49, 49), vote(2, 'Confirmed', 50, 50), vote(1, 'Not Sustained', 47, 52), vote(7, 'Well Taken', 51, 47))
    const brokenTie = vi.fn(async (roll) => roll === 2)
    expect(await letters(readList(xml, 119, 1), brokenTie)).toBe('nvyny-y')
    expect(brokenTie.mock.calls.map(([roll]) => roll)).toEqual([2, 3])
  })

  it('refuses a list that is not the session asked for, which senate.gov sends when a list does not exist yet', () => {
    expect(readList(list(2, vote(1, 'Passed')), 120, 1)).toBeNull()
    expect(readList(list(2, vote(1, 'Passed')), 119, 1)).toBeNull()
  })

  it('stops on a result it does not know, a vote with two outcomes, a repeated number or an empty list', () => {
    expect(() => readList(list(1, vote(1, 'Postponed')), 119, 1)).toThrow(/119-1 roll 1: unknown result "Postponed"/)
    expect(() => readList(list(1, '<vote><vote_number>1</vote_number><result>Confirmed</result><result>Rejected</result></vote>'), 119, 1)).toThrow(/expected one result/)
    expect(() => readList(list(1, vote(1, 'Passed'), vote(1, 'Passed')), 119, 1)).toThrow(/bad or repeated/)
    expect(() => readList(list(1), 119, 1)).toThrow(/no votes/)
  })

  it('reads the tie breaker from the vote\'s own record', () => {
    const record = (who, how) => `<roll_call_vote><tie_breaker><by_whom>${who}</by_whom><tie_breaker_vote>${how}</tie_breaker_vote></tie_breaker></roll_call_vote>`
    expect(vicePresidentVotedYes(record('Vice President of the United States', 'Yea'))).toBe(true)
    expect(vicePresidentVotedYes(record('', ''))).toBe(false)
    expect(vicePresidentVotedYes('<roll_call_vote><tie_breaker><by_whom/><tie_breaker_vote/></tie_breaker></roll_call_vote>')).toBe(false)
    expect(() => vicePresidentVotedYes('<html>Page not found</html>')).toThrow(/no <tie_breaker>/)
  })

  it('wrote the website\'s file and the iPhone app\'s from the same results', () => {
    const { readOn, sessions } = SENATE_RESULTS
    const list = Object.entries(sessions).map(([key, s]) => {
      const [congress, session] = key.split('-').map(Number)
      expect(s.outcomes).toMatch(/^[ynv-]+$/)
      expect(s.last).toBe(s.outcomes.length)
      return { congress, session, outcomes: s.outcomes }
    })
    expect(readFileSync('shared/senateResults.generated.js', 'utf8')).toBe(jsFile(readOn, list))
    expect(readFileSync('ios/BallotWatch/Services/SenateResults.generated.swift', 'utf8')).toBe(swiftFile(readOn, list))
  })
})
