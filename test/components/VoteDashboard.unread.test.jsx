// Value: protects=the difference between "no votes" and "not read"; fails_when=a failed read says that a member has no votes, or that something is loading; why_new=an
//   empty list said "Loading from Congress.gov" (review of December 27, 2026); seam=the mocked services
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const from = vi.hoisted(() => ({ ours: null, theirs: [] }))
vi.mock('../../src/services/supabaseVotes', () => ({ getMemberDashboardData: async () => from.ours }))
vi.mock('../../src/services/congress', () => ({ getMemberVotes: async () => { if (from.theirs instanceof Error) throw from.theirs; return from.theirs }, explainBillFromOfficialSummary: async () => null }))
import VoteDashboard from '../../src/components/VoteDashboard'

afterEach(cleanup)
const UNREAD = 'The votes could not be read just now. Load the page again in a moment.'
it.each([
  ['our record and theirs could not be read', { unread: true, votes: [] }, [], UNREAD],
  ['theirs fails', null, new Error('down'), UNREAD],
  ['there are none', null, [], 'No recorded votes to show for this member right now.'],
  ['theirs has some', { unread: true, votes: [] }, [{ billNumber: 'H.R. 1', congress: 119, position: 'Yea', date: '2026-12-01', billTitle: 'A bill' }], 'These votes come straight from Congress.gov, and there can be more than are shown here.'],
])('when %s', async (_when, ours, theirs, said) => {
  Object.assign(from, { ours, theirs })
  const { container } = render(<MemoryRouter><VoteDashboard bioguideId="P000197" /></MemoryRouter>)
  expect(await screen.findByText(said)).toBeInTheDocument()
  expect(container.querySelectorAll('.dash-stale-banner, .dash-empty')).toHaveLength(1)
  expect(container.textContent).not.toMatch(/Loading/)
})
