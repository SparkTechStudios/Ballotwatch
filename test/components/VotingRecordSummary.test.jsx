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
