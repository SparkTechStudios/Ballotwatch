// Value: protects=what the list of votes says when our own copy of them is not there; fails_when=a failed read reads as "no votes", an introduced bill as a vote,
//   or a source is wrong; why_new=reviews of December 27, 2026: "Voted Sponsor" under a bill nobody had voted on; seam=our copy is mocked, the official record is
//   the real service with mocked answers
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const net = vi.hoisted(() => ({ ours: null, answers: {} }))
vi.mock('../../src/services/supabaseVotes', () => ({ getMemberDashboardData: async () => net.ours }))
vi.mock('axios', () => {
  const get = async (url, { params } = {}) => { const [, found] = Object.entries(net.answers).find(([part]) => url.includes(part)) || []; const answer = typeof found === 'function' ? found(params) : found; if (!answer || answer instanceof Error) throw answer || new Error(`down: ${url}`); return { data: answer } }
  return { default: { create: () => ({ get, interceptors: { request: { use() {} }, response: { use() {} } } }), get } }
})
import VoteDashboard from '../../src/components/VoteDashboard'

const UNREAD = 'The votes could not be read just now. Load the page again in a moment.'
const NONE = 'No recorded votes to show for this member right now.'
// As Congress.gov answers (read on December 27, 2026): the state in full, the terms as a list, a bill's kind and number apart, and the
// question only with the votes of the members.
const member = (chamber, lastName = 'Pelosi', state = 'California', stateCode = 'CA') => ({ member: { bioguideId: 'P000197', lastName, state, terms: [{ chamber: 'House of Representatives', stateCode }, { chamber, stateCode }] } })
const cast = (voteCast, voteQuestion = 'On Passage') => ({ houseRollCallVoteMemberVotes: { voteQuestion, results: [{ bioguideID: 'A000055', voteCast: 'Nay' }, { bioguideID: 'P000197', voteCast }] } })
const roll = (rollCallNumber, startDate = '2026-12-01T23:30:00-05:00', sessionNumber = 2, more = { legislationType: 'HR', legislationNumber: String(rollCallNumber) }) => ({ rollCallNumber, sessionNumber, startDate, ...more })
const HOUSE = { '/house-vote/119/2/7/members': cast('Aye') }
const list = { '/house-vote/119': { houseRollCallVotes: [roll(7)], pagination: { count: 1 } } }
// Two in the wrong order, and an amendment as Congress.gov gives it.
const introduced = { '/sponsored-legislation': { sponsoredLegislation: [{ type: 'HR', number: '9', congress: 119, title: 'A Bill Nobody Voted On', introducedDate: '2026-11-01' }, { amendmentNumber: '7061', congress: 119, introducedDate: '2026-12-10', type: null, url: 'https://api.congress.gov/v3/amendment/119/samdt/7061?format=json' }] } }
const senate = (vote) => vi.fn(async (url) => (/vote_menu/.test(url)
  ? { ok: true, text: async () => '<vote><vote_number>00012</vote_number><vote_date>01-Dec</vote_date><issue>S. 5</issue><question>On Passage</question><result>Agreed to</result><title>A Senate Bill</title></vote>' }
  : vote))

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T12:00:00Z') }) })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

async function open(ours, answers, fetched) {
  Object.assign(net, { ours, answers })
  if (fetched) vi.stubGlobal('fetch', fetched)
  const { container } = render(<MemoryRouter><VoteDashboard bioguideId="P000197" /></MemoryRouter>)
  await vi.waitFor(() => expect(container.querySelector('.dash-loading')).toBeNull())
  expect(container.querySelectorAll('.dash-stale-banner, .dash-empty')).toHaveLength(1)
  return { said: container.querySelector('.dash-stale-banner, .dash-empty').textContent, cards: [...container.querySelectorAll('.dash-vote-card')].map((card) => card.textContent), container }
}
const down = { unread: true, votes: [] }

// Also for a reader in Tokyo, where it is already the next day.
it.each(['America/New_York', 'Asia/Tokyo'])('shows the votes of the official record, and names where they come from (%s)', async (zone) => {
  vi.stubEnv('TZ', zone)
  const house = await open(down, { ...HOUSE, ...list, '/member/': member('House of Representatives') })
  expect(house).toMatchObject({ said: 'These votes come straight from Congress.gov, newest first. There can be more than are shown here.', cards: ['HR7YesRoll 7 · Dec 1, 2026 · Official recordOn Passage'] })
  expect(screen.getByLabelText('Voted Yes')).toBeInTheDocument()
  cleanup()
  // The Senate writes its members without accents, and has two of one last name.
  const one = (last, state, vote) => `<member><member_full>${last}</member_full><last_name>${last}</last_name><first_name>A</first_name><state>${state}</state><vote_cast>${vote}</vote_cast></member>`
  const xml = `<vote_date>December 1, 2026,  11:30 PM</vote_date>${one('Lujan', 'AZ', 'Yea')}${one('Graham', 'NM', 'Yea')}${one('Lujan', 'NM', 'Nay')}`
  const upper = await open(null, { '/member/': member('Senate', 'Luján', 'New Mexico', 'NM') }, senate({ ok: true, text: async () => xml }))
  expect(upper).toMatchObject({ said: 'These votes come straight from senate.gov, newest first. There can be more than are shown here.', cards: ['S. 5NoRoll 12 · Dec 1, 2026 · Official recordA Senate Bill'] })
})

it('reads the whole list of the House to know the newest, and links the bill', async () => {
  const more = { '/house-vote/119': ({ limit, offset }) => ({ pagination: { count: limit + 2 }, houseRollCallVotes: offset ? [roll(9, '2026-12-20T00:10:00-05:00'), roll(7)] : [roll(240, '2025-09-08T18:56:00-04:00', 1), roll(8, '2026-12-02T10:00:00-05:00', 2, {})] }) }
  const answers = { '/119/2/9/members': cast('Yea'), ...HOUSE, '/119/2/8/members': cast('Present', 'Call of the House'), '/119/1/240/members': cast('No'), ...more, '/member/': member('House of Representatives') }
  expect((await open(null, answers)).cards).toEqual([
    'HR9YesRoll 9 · Dec 20, 2026 · Official recordOn Passage', 'PresentRoll 8 · Dec 2, 2026 · Official recordCall of the House', 'HR7YesRoll 7 · Dec 1, 2026 · Official recordOn Passage', 'HR240NoRoll 240 · Sep 8, 2025 · Official recordOn Passage',
  ])
  const cards = [...document.querySelectorAll('.dash-card-content')]
  expect(cards.map(({ style }) => style.cursor)).toEqual(['pointer', 'default', 'pointer', 'pointer'])
  // For a keyboard too.
  expect(cards.map((card) => card.querySelector('h4 a')?.getAttribute('href'))).toEqual(['/bill/119/hr/9', undefined, '/bill/119/hr/7', '/bill/119/hr/240'])
  cleanup()
  // A page of the list that does not come: then nobody knows the newest.
  const half = { ...answers, '/house-vote/119': (params) => (params.offset ? new Error('down') : more['/house-vote/119'](params)) }
  expect((await open(null, half)).said).toBe(UNREAD)
})

// They were plain text until December 30, 2026. Roll 240 is of the first session, so of another year than the others.
it('links each vote of the official record to its page and to its own source, and an introduced bill to neither', async () => {
  const links = () => [...document.querySelectorAll('.dash-vote-card')].map((card) => [...card.querySelectorAll('.dash-card-date a')].map((link) => `${link.textContent}: ${link.getAttribute('href')}`))
  const both = { '/house-vote/119': { houseRollCallVotes: [roll(7), roll(240, '2025-09-08T18:56:00-04:00', 1)], pagination: { count: 2 } } }
  await open(down, { ...HOUSE, '/119/1/240/members': cast('No'), ...both, '/member/': member('House of Representatives') })
  expect(links()).toEqual([
    ['Roll 7: /vote/119/house/2/7', 'Official record: https://clerk.house.gov/Votes/20267'],
    ['Roll 240: /vote/119/house/1/240', 'Official record: https://clerk.house.gov/Votes/2025240'],
  ])
  cleanup()
  const xml = '<vote_date>December 1, 2026,  11:30 PM</vote_date><member><last_name>Sanders</last_name><state>VT</state><vote_cast>Nay</vote_cast></member>'
  await open(down, { '/member/': member('Senate', 'Sanders', 'Vermont', 'VT') }, senate({ ok: true, text: async () => xml }))
  expect(links()).toEqual([['Roll 12: /vote/119/senate/2/12', 'Official record: https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00012.htm']])
  cleanup()
  await open(down, { ...introduced, '/member/': member('House of Representatives') })
  expect(links()).toEqual([[], []])
})

it('never looks for a senator among the votes of the House', async () => {
  // senate.gov lets no browser read it for another site: fetch fails there.
  const { said } = await open(null, { ...HOUSE, ...list, '/member/': member('Senate', 'Sanders', 'Vermont', 'VT') }, vi.fn(async () => { throw new TypeError('Failed to fetch') }))
  expect(said).toBe(UNREAD)
})

it('never calls a bill that they introduced a vote', async () => {
  const { said, cards, container } = await open(null, { ...introduced, '/member/': member('House of Representatives') })
  expect(said).toBe('The votes could not be read just now. These are bills and amendments that this member introduced, from Congress.gov. They are not votes.')
  expect(cards).toEqual(['S.Amdt. 7061IntroducedDec 10, 2026An amendment', 'HR9IntroducedNov 1, 2026A Bill Nobody Voted On'])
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
