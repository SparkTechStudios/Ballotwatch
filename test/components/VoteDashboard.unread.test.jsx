// Value: protects=what the list of votes says when our own copy of them is not there; fails_when=a failed read reads as "no votes", an introduced bill as a vote,
//   or a source is wrong; why_new=reviews of December 27, 2026: "Voted Sponsor" under a bill nobody had voted on; seam=our copy is mocked, the official record is
//   the real service with mocked answers
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const net = vi.hoisted(() => ({ ours: null, answers: {} }))
vi.mock('../../src/services/supabaseVotes', () => ({ getMemberDashboardData: async () => net.ours }))
vi.mock('axios', () => {
  const get = async (url) => { const [, answer] = Object.entries(net.answers).find(([part]) => url.includes(part)) || []; if (!answer || answer instanceof Error) throw answer || new Error(`down: ${url}`); return { data: answer } }
  return { default: { create: () => ({ get, interceptors: { request: { use() {} }, response: { use() {} } } }), get } }
})
import VoteDashboard from '../../src/components/VoteDashboard'

const UNREAD = 'The votes could not be read just now. Load the page again in a moment.'
const NONE = 'No recorded votes to show for this member right now.'
const member = (chamber) => ({ member: { bioguideId: 'P000197', lastName: 'Pelosi', state: 'CA', terms: { item: [{ chamber }] } } })
const HOUSE = { '/house-vote/119/2/7/members': { houseRollCallVoteMemberVotes: { results: [{ bioguideID: 'P000197', voteCast: 'Aye' }] } } }
const list = { '/house-vote/119': { houseRollCallVotes: [{ rollCallNumber: 7, sessionNumber: 2, legislationNumber: 'HR1', voteQuestion: 'On Passage', startDate: '2026-12-01' }] } }
const introduced = { '/sponsored-legislation': { sponsoredLegislation: [{ type: 'HR', number: '9', congress: 119, title: 'A Bill Nobody Voted On', introducedDate: '2026-11-01' }] } }
const senate = (vote) => vi.fn(async (url) => (/vote_menu/.test(url)
  ? { ok: true, text: async () => '<vote><vote_number>00012</vote_number><vote_date>01-Dec</vote_date><issue>S. 5</issue><question>On Passage</question><result>Agreed to</result><title>A Senate Bill</title></vote>' }
  : vote))

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T12:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals() })

async function open(ours, answers, fetched) {
  Object.assign(net, { ours, answers })
  if (fetched) vi.stubGlobal('fetch', fetched)
  const { container } = render(<MemoryRouter><VoteDashboard bioguideId="P000197" /></MemoryRouter>)
  await vi.waitFor(() => expect(container.querySelector('.dash-loading')).toBeNull())
  expect(container.querySelectorAll('.dash-stale-banner, .dash-empty')).toHaveLength(1)
  return { said: container.querySelector('.dash-stale-banner, .dash-empty').textContent, cards: [...container.querySelectorAll('.dash-vote-card')].map((card) => card.textContent), container }
}
const down = { unread: true, votes: [] }

it('shows the votes of the official record, and names where they come from', async () => {
  const house = await open(down, { ...HOUSE, ...list, '/member/': member('House of Representatives') })
  expect(house).toMatchObject({ said: 'These votes come straight from Congress.gov, and there can be more than are shown here.', cards: [expect.stringMatching(/^HR1Yes/)] })
  expect(screen.getByLabelText('Voted Yes')).toBeInTheDocument()
  cleanup()
  const xml = '<vote_date>December 1, 2026, 05:30 PM</vote_date><member><last_name>Pelosi</last_name><state>CA</state><vote_cast>Nay</vote_cast></member>'
  const upper = await open(null, { '/member/': member('Senate') }, senate({ ok: true, text: async () => xml }))
  expect(upper).toMatchObject({ said: 'These votes come straight from senate.gov, and there can be more than are shown here.', cards: [expect.stringMatching(/No/)] })
})

it('never calls a bill that they introduced a vote', async () => {
  const { said, cards, container } = await open(null, { ...introduced, '/member/': member('House of Representatives') })
  expect(said).toBe('The votes could not be read just now. These are the newest bills that this member introduced, from Congress.gov. They are not votes.')
  expect(cards).toEqual([expect.stringMatching(/^HR9Introduced.*A Bill Nobody Voted On$/)])
  expect(container.querySelector('[aria-label^="Voted"]')).toBeNull()
})

it('says that nothing could be read, also when only the single votes fail', async () => {
  expect((await open(null, {})).said).toBe(UNREAD)
  cleanup()
  expect((await open(null, { '/2/7/members': new Error('down'), ...list, '/member/': member('House of Representatives') })).said).toBe(UNREAD)
  cleanup()
  expect((await open(null, { '/member/': member('Senate') }, senate({ ok: false, status: 503 }))).said).toBe(UNREAD)
  cleanup()
  // Our copy failed, and theirs has none: that is no proof either.
  expect((await open(down, { '/house-vote/': { houseRollCallVotes: [] }, '/member/': member('House of Representatives') })).said).toBe(UNREAD)
})

it('says that there are none only when both say so', async () => {
  expect((await open(null, { '/house-vote/': { houseRollCallVotes: [] }, '/member/': member('House of Representatives') })).said).toBe(NONE)
})
