// Value: protects=the record an election of the Speaker is checked against before it is stored: the House Clerk's own;
//   fails_when=Congress.gov's wrong totals keep a right ballot out, a doubtful Clerk file lets one in, or a Clerk that is down stops the import;
//   why_new=on 5 of the 20 ballots from 2023 to 2025 Congress.gov's list or totals were off; seam=fetchCongressApi and fetch
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ question: 'Election of the Speaker', totals: [] as Array<{ candidate: string; total: number }>, members: [] as Array<[string, string]> }))
vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  sleep: async () => {},
  retry: async (fn: () => Promise<unknown>, attempts: number) => {
    for (let i = 1; ; i++) try { return await fn() } catch (error) { if (i >= attempts) throw error }
  },
  fetchCongressApi: async (endpoint: string) => {
    if (endpoint === '/house-vote/120') return { houseRollCallVotes: [{ congress: 120, rollCallNumber: 2, sessionNumber: 1, startDate: '2027-01-03T13:00:00-05:00' }] }
    if (endpoint === '/house-vote/120/1/2') {
      return { houseRollCallVote: { congress: 120, sessionNumber: 1, rollCallNumber: 2, startDate: '2027-01-03T13:00:00-05:00', voteQuestion: api.question, result: 'Jeffries', votePartyTotal: api.totals } }
    }
    if (endpoint === '/house-vote/120/1/2/members') {
      return { houseRollCallVoteMemberVotes: { results: api.members.map(([bioguideID, voteCast]) => ({ bioguideID, firstName: 'A', lastName: 'B', voteParty: 'D', voteState: 'NJ', voteCast })) } }
    }
    if (endpoint.startsWith('/member')) return { members: [] }
    throw new Error(`Congress API error: 404 Not Found for ${endpoint}`)
  },
}))

import { extractRecentVotes } from '../../etl/extractHouseVotes'
import { transformVoteData } from '../../etl/transform'

const config = { congressApiKey: 'k', supabaseUrl: 'u', supabaseServiceKey: 's', daysBack: 7, maxVotesPerRun: 100, dryRun: false } as never
const clerk = (totals: Array<[string, number]>, votes: Array<[string, string]>) => `<rollcall-vote><vote-metadata><congress>120</congress><session>1st</session><rollcall-num>2</rollcall-num><vote-question>Election of the Speaker</vote-question>
  ${totals.map(([c, n]) => `<totals-by-candidate><candidate>${c}</candidate><candidate-total>${n}</candidate-total></totals-by-candidate>`).join('')}</vote-metadata>
  <vote-data>${votes.map(([id, a]) => `<recorded-vote><legislator name-id="${id}">B</legislator><vote>${a}</vote></recorded-vote>`).join('')}</vote-data></rollcall-vote>`
const VOTES: Array<[string, string]> = [['P000001', 'Jeffries'], ['P000002', 'Johnson (LA)'], ['P000003', 'Jeffries'], ['P000004', 'Not Voting']]
const TOTALS: Array<[string, number]> = [['Jeffries', 2], ['Johnson (LA)', 1], ['Present', 0], ['Not Voting', 1]]

let house: ReturnType<typeof vi.fn>
const run = async (answer: () => Response) => {
  house = vi.fn(async (url: string) => (String(url).startsWith('https://clerk.house.gov/') ? answer() : new Response('', { status: 404 })))
  vi.stubGlobal('fetch', house)
  const extracted = await extractRecentVotes(config, new Date('2027-01-05T12:00:00Z'))
  const { votes, refused } = transformVoteData(extracted, config)
  return { votes: votes.map((v) => v.candidate ?? v.position), refused, asked: house.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('https://clerk.house.gov/')) }
}

beforeEach(() => {
  api.question = 'Election of the Speaker'
  api.members = [...VOTES]
  api.totals = [{ candidate: 'Jeffries', total: 2 }, { candidate: 'Johnson (LA)', total: 1 }, { candidate: 'Not Voting', total: 1 }]
})
afterEach(() => { vi.unstubAllGlobals() })

it('is the Clerk\'s, also where Congress.gov lists a member twice and counts both', async () => {
  // As on October 17, 2023: P000604 twice in the list, and Jeffries one too many in the totals.
  api.members.push(VOTES[0])
  api.totals[0].total = 3
  const { votes, refused, asked } = await run(() => new Response(clerk(TOTALS, VOTES)))
  expect(asked).toEqual(['https://clerk.house.gov/evs/2027/roll002.xml'])
  expect(refused).toEqual([])
  expect(votes).toEqual(['Jeffries', 'Johnson (LA)', 'Jeffries', 'Not Voting'])
})

it('keeps a ballot out that lacks a voter the Clerk counted', async () => {
  api.members.pop()
  const { votes, refused } = await run(() => new Response(clerk(TOTALS, VOTES)))
  expect(votes).toEqual([])
  expect(refused).toEqual([expect.stringContaining('house-120-1-2 was not stored: the members listed do not add up to the official totals (Not Voting: total 1, listed 0)')])
})

it('keeps a ballot out that gives two members each other\'s answer, though it adds up', async () => {
  api.members = [['P000001', 'Johnson (LA)'], ['P000002', 'Jeffries'], VOTES[2], VOTES[3]]
  const { votes, refused } = await run(() => new Response(clerk(TOTALS, VOTES)))
  expect(votes).toEqual([])
  expect(refused).toEqual([expect.stringContaining('P000001 has the answer "Johnson (LA)", but "Jeffries" in the House Clerk\'s record')])
})

it('keeps a ballot out that came without its members, and says so, so that the day is not taken for complete', async () => {
  api.members = []
  const { votes, refused } = await run(() => new Response(clerk(TOTALS, VOTES)))
  expect(votes).toEqual([])
  expect(refused).toEqual([expect.stringContaining('house-120-1-2 was not stored')])
})

it('is Congress.gov\'s when the Clerk cannot be reached, after a second try', async () => {
  const down = await run(() => new Response('', { status: 503 }))
  expect(down.asked).toHaveLength(2)
  expect(down.refused).toEqual([])
  expect(down.votes).toHaveLength(4)

  api.totals[0].total = 3
  const { votes, refused } = await run(() => new Response('', { status: 503 }))
  expect(votes).toEqual([])
  expect(refused).toEqual([expect.stringContaining('Jeffries: total 3, listed 2')])
})

it.each([
  ['names a candidate twice in its totals', clerk([['Jeffries', 215], ...TOTALS], VOTES)],
  ['is not the file it should be', '<html>Page moved</html>'],
])('is nobody\'s when the Clerk\'s file %s: the ballot waits', async (_name, xml) => {
  const { votes, refused } = await run(() => new Response(xml))
  expect(votes).toEqual([])
  expect(refused).toEqual([expect.stringContaining('there are no official totals to check it against')])
})

it('is not asked for on an ordinary vote', async () => {
  api.question = 'On Passage'
  api.members = [['P000001', 'Yea'], ['P000002', 'Nay']]
  expect(await run(() => new Response('', { status: 500 }))).toEqual({ votes: ['Yea', 'Nay'], refused: [], asked: [] })
})
