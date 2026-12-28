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

// What a reader is told: the time, the one big line, the line below it, and a row for each way to vote.
const text = (container, selector) => container.querySelector(selector)?.textContent.trim()
const said = async ({ container }) => {
  await screen.findByRole('heading', { name: 'The Record, Up Front' })
  return {
    over: text(container, '.pol-record-congress'),
    lead: text(container, '.pol-record-lead'),
    note: text(container, '.pol-record-note'),
    rows: Object.fromEntries([...container.querySelectorAll('.pol-record-rows li')].map((row) => [text(row, '.pol-record-row-label'), `${text(row, '.pol-record-row-n')}, ${text(row, '.pol-record-row-share')}`])),
  }
}
const open = (props = {}) => said(render(<VotingRecordSummary bioguideId="J000299" party="Republican" displayName="Mike Johnson" {...props} />))
const answer = (data) => services.getMemberDashboardData.mockResolvedValue({ votes: [], ...data })

describe('VotingRecordSummary', () => {
  it('puts the sourced ideology estimate and voting history in the first summary', async () => {
    const { lead, note, rows } = await open({ bioguideId: 'O000172', party: 'Democratic', displayName: 'Alexandria Ocasio-Cortez' })

    expect(lead).toBe('92% of 90 yes or no votes went with most Democrats')
    expect(note).toBe('The rest went against them, or the Democrats were evenly split. Independents who caucus with the Democrats count with them here. This describes the record. It is not a grade.')
    expect(rows).toEqual({ Yes: '60, 60%', No: '30, 30%', Present: '0, 0%', Missed: '10, 10%' })
    expect(screen.getByRole('heading', { name: /^Voted In 90 Of 100/ })).toBeInTheDocument()
    expect(screen.getByText('Liberal-aligned voting record')).toBeInTheDocument()
    expect(screen.getByText('Official party: Democratic')).toBeInTheDocument()
    expect(screen.getByText('Estimated by Voteview from 535 votes in the 119th Congress, high confidence')).toBeInTheDocument()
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

// Value: protects=whom the party figure is about; fails_when=an independent is compared with themselves (100% "with party" for Kevin Kiley), or a
//   figure from the newest votes stands beside a total of all of them; why_new=both were on the page until December 27, 2026; seam=the mocked services above
describe('VotingRecordSummary and the party figure', () => {
  const stats = { congress: 119, total_votes: 1000, yea_count: 600, nay_count: 300, present_count: 1, not_voting_count: 99, party_loyalty_pct: 100 }

  it('compares nobody with themselves', async () => {
    answer({ stats })
    const { lead, note, rows } = await open({ bioguideId: 'K000401', party: 'Independent', displayName: 'Kevin Kiley' })
    expect(lead).toBe('901 of 1,000 recorded votes cast')
    expect(note).toBe('Kevin Kiley is not compared with a party: an independent, and no party caucus is on record.')
    expect(rows).toEqual({ Yes: '600, 60%', No: '300, 30%', Present: '1, under 1%', Missed: '99, 10%' })
  })

  it('says with whom an independent caucuses, and that nothing was against them at 100%', async () => {
    answer({ stats })
    const { lead, note } = await open({ bioguideId: 'S000033', party: 'Independent', displayName: 'Bernard Sanders' })
    expect(lead).toBe('100% of 900 yes or no votes went with most Democrats')
    expect(note).toBe('Bernard Sanders is an independent who caucuses with the Democrats and counts with them here. This describes the record. It is not a grade.')
  })

  it('says that something could not be read, and never that there is nothing', async () => {
    services.getMemberDashboardData.mockResolvedValue({ unread: true, votes: [], stats: null })
    await open()
    expect(document.body.textContent).toContain('The votes could not be read just now.')
    expect(document.body.textContent).not.toContain('No recorded votes yet')
    cleanup()
    // One yes, and nobody knows how the others voted.
    answer({ stats: null, votes: [{ position: 'Yea', roll_call_id: 'house-119-2-1' }], complete: true })
    const { lead, note, rows } = await open()
    expect([lead, note]).toEqual(['1 of 1 recorded vote cast', 'How other Republicans voted is not known for all of these votes just now, so there is nothing to compare with.'])
    expect(rows.Yes).toBe('1, 100%')
    cleanup()
    answer({ stats: null, votes: [], complete: true })
    await open()
    expect(document.body.textContent).toContain('No recorded votes yet.')
  })

  it('explains the party figure, and rounds no exception away', async () => {
    answer({ stats: { ...stats, yea_count: 998, nay_count: 1, not_voting_count: 0, party_loyalty_pct: 99 } })
    const { rows } = await open()
    expect(screen.getByRole('button', { name: 'What does “Votes with party” mean?' })).toBeInTheDocument()
    expect(rows).toEqual({ Yes: '998, over 99%', No: '1, under 1%', Present: '1, under 1%', Missed: '0, 0%' })
    expect(document.body.textContent).toContain('Voting present counts as a vote cast.')
  })

  it('has one figure from the totals, whatever the newest votes would give', async () => {
    const against = { position: 'Nay', voted_at: '2026-12-10', roll_call_id: 'house-119-2-500', roll_call_stats: { dem_yea: 5, dem_nay: 200, rep_yea: 210, rep_nay: 3, ind_yea: 0, ind_nay: 0 } }
    answer({ stats: { ...stats, party_loyalty_pct: 84 }, votes: [against], complete: false })
    const { lead, over } = await open()
    expect(lead).toBe('84% of 900 yes or no votes went with most Republicans')
    expect(over).toMatch(/^119th Congress, /)
    expect(document.body.textContent).not.toMatch(/Breaks from party/)
  })

  it('says so when only the newest votes could be read', async () => {
    const votes = [1, 2].map((n) => ({ position: 'Yea', voted_at: '2026-12-10', roll_call_id: `house-119-2-${n}`, roll_call_stats: { dem_yea: 5, dem_nay: 200, rep_yea: 210, rep_nay: 3, ind_yea: 0, ind_nay: 0 } }))
    answer({ stats: null, votes, complete: false })
    const { lead, over } = await open()
    expect(over).toBe('The newest 2 votes in the 119th Congress')
    expect(lead).toBe('100% of 2 yes or no votes went with most Republicans')
    cleanup()
    // An even split is a vote that did not go with most of them, as in the totals of the night.
    answer({ stats: null, votes: [votes[0], { ...votes[1], roll_call_stats: { ...votes[1].roll_call_stats, rep_yea: 100, rep_nay: 100 } }], complete: false })
    expect((await open()).lead).toBe('50% of 2 yes or no votes went with most Republicans')
    cleanup()
    // Of one it is not known how the party voted.
    answer({ stats: null, votes: [votes[0], { ...votes[1], roll_call_stats: null }], complete: false })
    expect(await open()).toMatchObject({ lead: '2 of 2 recorded votes cast', note: expect.stringMatching(/is not known for all of these votes just now/) })
  })
})

// Value: protects=participation after an election of the Speaker; fails_when=a vote by name counts as missed; why_new=it is in total_votes only; seam=the mocked services above
describe('VotingRecordSummary and a vote by name', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-01T12:00:00Z') }) })
  afterEach(() => { vi.useRealTimers() })

  it('counts it as a vote cast', async () => {
    answer({ stats: { total_votes: 10, yea_count: 6, nay_count: 3, present_count: 0, not_voting_count: 0, party_loyalty_pct: 92 } })
    expect((await open()).rows).toEqual({ Yes: '6, 60%', No: '3, 30%', Present: '0, 0%', 'For Speaker, by name': '1, 10%', Missed: '0, 0%' })
    expect(screen.getByRole('heading', { name: /^Voted In 10 Of 10/ })).toBeInTheDocument()
  })

  it('has no figure for agreeing with a party before the first yes or no', async () => {
    const stats = { congress: 120, total_votes: 1, yea_count: 0, nay_count: 0, present_count: 0, not_voting_count: 0, party_loyalty_pct: 0 }
    answer({ stats })
    expect(await open()).toMatchObject({ lead: '1 of 1 recorded vote cast', note: 'There is no yes or no vote yet to compare with other Republicans.' })
    cleanup()
    answer({ stats: { ...stats, total_votes: 2, nay_count: 1 } })
    expect((await open()).lead).toBe('0% of 1 yes or no vote went with most Republicans')
  })

  // The votes read go back into the Congress before; the ideology data is from the 119th until it is replaced.
  it('shows figures of one Congress, and says which one the estimate is from', async () => {
    const against = { position: 'Nay', voted_at: '2026-12-10', roll_call_id: 'house-119-2-500', roll_call_stats: { dem_yea: 5, dem_nay: 200, rep_yea: 210, rep_nay: 3, ind_yea: 0, ind_nay: 0 } }
    const speaker = { position: 'Candidate', candidate: 'Johnson (LA)', voted_at: '2027-01-03', roll_call_id: 'house-120-1-2', roll_call_stats: null }
    const stats = { congress: 120, total_votes: 1, yea_count: 0, nay_count: 0, present_count: 0, not_voting_count: 0, party_loyalty_pct: 0 }
    const show = async (data) => {
      answer(data)
      const { over, lead } = await open()
      const from = screen.getByText(/^Estimated by Voteview/).textContent
      cleanup()
      return [over, lead, from]
    }
    const estimate = 'Estimated by Voteview from 535 votes in the 119th Congress, high confidence'
    const now = ['120th Congress, since January 3, 2027', '1 of 1 recorded vote cast', estimate]
    expect(await show({ stats, votes: [speaker, against] })).toEqual(now)
    // Without totals the newest vote says which Congress it is.
    expect(await show({ stats: null, votes: [speaker, against] })).toEqual(now)
    expect(await show({ stats: { ...stats, congress: 119, nay_count: 1 }, votes: [against] })).toEqual(['119th Congress, January 3, 2025 to January 3, 2027', '0% of 1 yes or no vote went with most Republicans', estimate])
  })

  it('counts it the same from the votes alone, and says of how many it is not known', async () => {
    const votes = [{ position: 'Candidate', candidate: 'Emmer' }, { position: 'Yea' }, { position: 'Nay' }, { position: 'Not Voting' }, { position: null }]
      .map((v, i) => ({ ...v, roll_call_id: `house-119-1-${i + 2}`, voted_at: '2025-01-03' }))
    answer({ stats: null, votes })
    // The fifth is neither cast nor missed. Without it the page would say that this member voted in three of four.
    const { rows } = await open()
    expect(rows).toEqual({ Yes: '1, 20%', No: '1, 20%', Present: '0, 0%', 'For Speaker, by name': '1, 20%', Missed: '1, 20%', 'Not known just now': '1, 20%' })
    expect(document.body.textContent).toMatch(/3 of 5 recorded votes cast, and 1 not known just now/)
    expect(document.body.textContent).not.toMatch(/Voted In/)
  })
})
