// Value: protects=an election of the Speaker being stored only with the answers in the House Clerk's own record;
//   fails_when=a doubtful or missing Clerk file lets a ballot in, or a ballot that could not be read passes for a complete day;
//   why_new=on 5 of the 20 ballots from 2023 to 2025 Congress.gov's list or totals were off; seam=fetchCongressApi and fetch
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ question: 'Election of the Speaker', members: [] as Array<[string, string]>, roll: 2, membersDown: false, detail: true, listDown: '', listEmpty: false, startDate: '2027-01-03T13:00:00-05:00' }))
vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  sleep: async () => {},
  retry: async (fn: () => Promise<unknown>, attempts: number) => {
    for (let i = 1; ; i++) try { return await fn() } catch (error) { if (i >= attempts) throw error }
  },
  fetchCongressApi: async (endpoint: string) => {
    if (endpoint === '/house-vote/120' && api.listDown) throw new Error(api.listDown)
    if (endpoint === '/house-vote/120' && api.listEmpty) return { pagination: { count: 1 } }
    if (endpoint === '/house-vote/120') return { houseRollCallVotes: [{ congress: 120, rollCallNumber: 2, sessionNumber: 1, startDate: '2027-01-03T13:00:00-05:00' }] }
    if (endpoint === '/house-vote/120/1/2') {
      if (!api.detail) return {}
      return { houseRollCallVote: { congress: 120, sessionNumber: 1, rollCallNumber: api.roll, startDate: api.startDate, voteQuestion: api.question, result: 'Jeffries' } }
    }
    if (endpoint === '/house-vote/120/1/2/members') {
      if (api.membersDown) throw new Error('Congress API error: 503')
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
  const report = { skippedForTime: 0, cutShort: [], failed: [] as string[] }
  const extracted = await extractRecentVotes(config, new Date('2027-01-05T12:00:00Z'), Number.POSITIVE_INFINITY, report)
  const { votes, refused } = transformVoteData(extracted, config)
  return { votes: votes.map((v) => v.candidate ?? v.position), refused, failed: report.failed, asked: house.mock.calls.map(([url]) => String(url)).filter((url) => url.startsWith('https://clerk.house.gov/')) }
}

const good = () => new Response(clerk(TOTALS, VOTES))

beforeEach(() => { Object.assign(api, { question: 'Election of the Speaker', members: [...VOTES], roll: 2, membersDown: false, detail: true, listDown: '', listEmpty: false, startDate: '2027-01-03T13:00:00-05:00' }) })
afterEach(() => { vi.unstubAllGlobals() })

it('is stored when both lists agree, also where Congress.gov lists a member twice', async () => {
  // As on October 17, 2023: P000604 twice in the list.
  api.members.push(VOTES[0])
  expect(await run(good)).toEqual({ votes: ['Jeffries', 'Johnson (LA)', 'Jeffries', 'Not Voting'], refused: [], failed: [], asked: ['https://clerk.house.gov/evs/2027/roll002.xml'] })
})

it.each([
  ['lacks a voter the Clerk has', VOTES.slice(0, 3), 'P000004: nothing here, "Not Voting" there'],
  ['gives two members each other\'s answer, though it adds up', [['P000001', 'Johnson (LA)'], ['P000002', 'Jeffries'], VOTES[2], VOTES[3]], 'P000001: "Johnson (LA)" here, "Jeffries" there; P000002: "Jeffries" here, "Johnson (LA)" there'],
  ['came without its members', [], 'it came without its members'],
])('is kept out, whole, when it %s', async (_name, members, why) => {
  api.members = members as typeof api.members
  const { votes, refused } = await run(good)
  expect(votes).toEqual([])
  expect(refused).toEqual([expect.stringContaining('house-120-1-2 was not stored: ')])
  expect(refused![0]).toContain(why)
})

it.each([
  ['cannot be reached', () => new Response('', { status: 503 }), 3],
  ['names a candidate twice in its totals', () => new Response(clerk([['Jeffries', 215], ...TOTALS], VOTES)), 1],
  ['has another file there', () => new Response('<html>Page moved</html>'), 1],
])('waits when the Clerk %s: nobody else can say that each answer is right', async (_name, answer, tries) => {
  const { votes, refused, asked } = await run(answer)
  expect(votes).toEqual([])
  expect(refused).toEqual([expect.stringContaining("the House Clerk's record, which it is checked against, could not be read")])
  expect(asked).toHaveLength(tries)
})

it('is not stored under another number than the one it was asked for by', async () => {
  api.roll = 3
  expect(await run(good)).toMatchObject({ votes: [], refused: [], failed: ['house-120-1-2 could not be read: Asked for house-120-1-2, but the answer is about house-120-1-3. The next run tries again.'] })
})

it('is reported when its members cannot be read', async () => {
  api.membersDown = true
  expect(await run(good)).toMatchObject({ votes: [], failed: [expect.stringMatching(/^house-120-1-2 could not be read: .*503/)] })
})

it.each([
  ['its details are missing', { detail: false }, /^house-120-1-2 could not be read: no details in the answer/],
  ['the list of votes cannot be read', { listDown: 'Congress API error: 503 Service Unavailable' }, /^House 120: the list of votes could not be read: .*503/],
  ['the answer has no list of votes', { listEmpty: true }, /^House 120: the list of votes could not be read: an answer without a list of votes/],
])('is reported when %s, so the day is not taken for complete', async (_name, change, message) => {
  Object.assign(api, change)
  expect(await run(good)).toMatchObject({ votes: [], refused: [], failed: [expect.stringMatching(message)] })
})

it('takes a Congress without a list of votes yet for one without votes', async () => {
  api.listDown = 'Congress API error: 404 Not Found'
  expect(await run(good)).toMatchObject({ votes: [], refused: [], failed: [] })
})

it('is not stored with a date outside its session', async () => {
  // By its year alone it would be stored as house-120-2-2. January 3 is the first day of the next session.
  for (const day of ['2028-01-05', '2028-01-03']) {
    api.startDate = `${day}T13:00:00-05:00`
    expect(await run(good)).toMatchObject({ votes: [], refused: [expect.stringContaining(`house-120-1-2 was not stored: its date, ${day}, is not in session 1 of Congress 120`)] })
  }
})

it('is not asked of the Clerk on an ordinary vote', async () => {
  api.question = 'On Passage'
  api.members = [['P000001', 'Yea'], ['P000002', 'Nay']]
  expect(await run(() => new Response('', { status: 500 }))).toEqual({ votes: ['Yea', 'Nay'], refused: [], failed: [], asked: [] })
})

it('is not looked for in a motion about the election, which is a yes or no', async () => {
  api.question = 'On Motion to Table the Election of the Speaker'
  api.members = [['P000001', 'Yea'], ['P000002', 'Nay']]
  expect(await run(() => new Response('', { status: 500 }))).toEqual({ votes: ['Yea', 'Nay'], refused: [], failed: [], asked: [] })
})
