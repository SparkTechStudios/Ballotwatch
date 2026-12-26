import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import VotingRecordSummary from '../../src/components/VotingRecordSummary.jsx'

const services = vi.hoisted(() => ({
  getMemberDashboardData: vi.fn(),
  getVotingIdeology: vi.fn(),
}))

vi.mock('../../src/services/supabaseVotes', () => ({
  getMemberDashboardData: services.getMemberDashboardData,
}))

vi.mock('../../src/services/voteviewIdeology', () => ({
  getVotingIdeology: services.getVotingIdeology,
}))

beforeEach(() => {
  services.getMemberDashboardData.mockResolvedValue({
    stats: {
      total_votes: 100,
      yea_count: 60,
      nay_count: 30,
      present_count: 0,
      party_loyalty_pct: 92,
    },
    votes: [],
  })
  services.getVotingIdeology.mockResolvedValue({
    available: true,
    label: 'Liberal-aligned voting record',
    confidence: 'High',
    placement: 33,
    votes: 535,
    congress: 119,
    methodologyUrl: 'https://voteview.com/articles/data_help_members',
  })
})

afterEach(cleanup)

describe('VotingRecordSummary', () => {
  it('puts the sourced ideology estimate and voting history in the first summary', async () => {
    render(<VotingRecordSummary bioguideId="O000172" party="Democratic" displayName="Alexandria Ocasio-Cortez" />)

    expect(await screen.findByText('Liberal-aligned voting record')).toBeInTheDocument()
    expect(screen.getByText('90%')).toBeInTheDocument()
    expect(screen.getByText('92%')).toBeInTheDocument()
    expect(screen.getByText('Official party: Democratic')).toBeInTheDocument()
  })

  it('states that analysis is not self-identification and declines unsupported narrow labels', async () => {
    render(<VotingRecordSummary bioguideId="O000172" party="Democratic" displayName="Alexandria Ocasio-Cortez" />)

    const details = await screen.findByText('How this estimate works')
    details.click()

    expect(screen.getByText(/not an official affiliation or self-identification/i)).toBeInTheDocument()
    expect(screen.getByText(/“populist” or “neoconservative” are not inferred/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /request a source-linked correction/i })).toHaveAttribute(
      'href',
      expect.stringContaining('data_correction.yml'),
    )
  })
})

// Value: protects=participation after an election of the Speaker; fails_when=a vote by name counts as missed; why_new=it is in total_votes only; seam=the mocked services above
describe('VotingRecordSummary and a vote by name', () => {
  it('counts it as a vote cast', async () => {
    services.getMemberDashboardData.mockResolvedValue({ stats: { total_votes: 10, yea_count: 6, nay_count: 3, present_count: 0, not_voting_count: 0, party_loyalty_pct: 92 }, votes: [] })
    render(<VotingRecordSummary bioguideId="J000299" party="Republican" displayName="Mike Johnson" />)
    expect(await screen.findByText('100%')).toBeInTheDocument()
  })

  it('has no figure for agreeing with a party before the first yes or no', async () => {
    const stats = { total_votes: 1, yea_count: 0, nay_count: 0, present_count: 0, not_voting_count: 0, party_loyalty_pct: 0 }
    services.getMemberDashboardData.mockResolvedValue({ stats, votes: [] })
    const figure = () => screen.getByText('Votes with own party').closest('div').querySelector('dd').textContent
    const { unmount } = render(<VotingRecordSummary bioguideId="J000299" party="Republican" displayName="Mike Johnson" />)
    expect(await screen.findByText('100%')).toBeInTheDocument()
    expect(figure()).toBe('Not listed')
    unmount()
    services.getMemberDashboardData.mockResolvedValue({ stats: { ...stats, total_votes: 2, nay_count: 1 }, votes: [] })
    render(<VotingRecordSummary bioguideId="J000299" party="Republican" displayName="Mike Johnson" />)
    expect(await screen.findByText('100%')).toBeInTheDocument()
    expect(figure()).toBe('0%')
  })

  // The votes read go back into the Congress before; the ideology data is from the 119th until it is replaced.
  it('shows figures of one Congress, and says which one the estimate is from', async () => {
    const against = { position: 'Nay', voted_at: '2026-12-10', roll_call_id: 'house-119-2-500', roll_call_stats: { dem_yea: 5, dem_nay: 200, rep_yea: 210, rep_nay: 3, ind_yea: 0, ind_nay: 0 } }
    const speaker = { position: 'Candidate', candidate: 'Johnson (LA)', voted_at: '2027-01-03', roll_call_id: 'house-120-1-2', roll_call_stats: null }
    const stats = { congress: 120, total_votes: 1, yea_count: 0, nay_count: 0, present_count: 0, not_voting_count: 0, party_loyalty_pct: 0 }
    const show = async (data) => {
      services.getMemberDashboardData.mockResolvedValue(data)
      const { container, unmount } = render(<VotingRecordSummary bioguideId="J000299" party="Republican" displayName="Mike Johnson" />)
      await screen.findByText('Recorded votes')
      const out = [container.querySelector('.pol-record-congress').textContent, ...[...container.querySelectorAll('.pol-record-stats dd')].map((dd) => dd.textContent), container.querySelector('.pol-record-source-line').textContent]
      unmount()
      return out
    }
    const estimate = 'Official party: RepublicanHigh model confidence'
    expect(await show({ stats, votes: [speaker, against] })).toEqual(['120th Congress', '1', '100%', 'Not listed', 'Not listed', `${estimate}, from the 119th Congress`])
    // Without totals the newest vote says which Congress it is.
    expect(await show({ stats: null, votes: [speaker, against] })).toEqual(['120th Congress', '1', '100%', 'Not listed', 'Not listed', `${estimate}, from the 119th Congress`])
    expect(await show({ stats: { ...stats, congress: 119, nay_count: 1, party_loyalty_pct: 0 }, votes: [against] })).toEqual(['119th Congress', '1', '100%', '0%', '100%', estimate])
  })

  it('counts it the same from the votes alone, and leaves out a vote whose name is not on record', async () => {
    const votes = [{ position: 'Candidate', candidate: 'Emmer' }, { position: 'Yea' }, { position: 'Nay' }, { position: 'Not Voting' }, { position: null }]
      .map((v, i) => ({ ...v, roll_call_id: `house-119-1-${i + 2}`, voted_at: '2025-01-03' }))
    services.getMemberDashboardData.mockResolvedValue({ stats: null, votes })
    render(<VotingRecordSummary bioguideId="J000299" party="Republican" displayName="Mike Johnson" />)
    // Three of four: the fifth is neither cast nor missed.
    expect(await screen.findByText('75%')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
  })
})
