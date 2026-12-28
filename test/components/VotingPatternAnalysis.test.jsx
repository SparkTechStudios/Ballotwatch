// Value: protects=what the voting analysis on a member's page says; fails_when=a number has no plain words, names something that was not used, an independent is
//   compared with themselves, or a vote without a bill has no name; why_new=it said "Signal Agreement" and "margin 0" until December 27, 2026; seam=the mocked services
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

const services = vi.hoisted(() => ({ dashboard: vi.fn(), donations: vi.fn(), correlation: vi.fn() }))
vi.mock('../../src/services/supabaseVotes', () => ({ getMemberDashboardData: services.dashboard }))
vi.mock('../../src/services/donations', () => ({ getDonationsByPoliticianName: services.donations, getMoneyVotesCorrelation: services.correlation }))

import VotingPatternAnalysis from '../../src/components/VotingPatternAnalysis'
import { recordDate } from '../../src/utils/recordDate.js'

const bill = { id: '119-s-4668', title: 'Protect College Sports Act', policy_area: 'Sports and Recreation' }
const vote = (n, position, change = {}) => ({
  roll_call_id: `senate-119-2-${n}`, position, voted_at: '2026-12-20', bill,
  roll_call: { question: 'On the Cloture Motion', description: null },
  roll_call_stats: { dem_yea: 40, dem_nay: 5, rep_yea: 10, rep_nay: 45, ind_yea: 0, ind_nay: 0 }, ...change,
})
const NOMINATION = { bill: null, roll_call: { question: 'On the Nomination', description: 'Peter A. Feldman, of the District of Columbia' } }
const VOTES = [vote(1, 'Nay'), vote(2, 'Yea', { ...NOMINATION, roll_call_stats: { dem_yea: 45, dem_nay: 0, rep_yea: 5, rep_nay: 50, ind_yea: 0, ind_nay: 0 } }), vote(3, 'Not Voting'), ...Array.from({ length: 57 }, (_, i) => vote(i + 4, 'Yea'))]
const SANDERS = { bioguideId: 'S000033', party: 'Independent', state: 'VT', directOrderName: 'Bernard Sanders' }

const open = async (member) => {
  const { container } = render(<VotingPatternAnalysis member={member} />)
  fireEvent.click(screen.getByRole('button', { name: 'Analyze voting patterns' }))
  await screen.findByText('Methodology and data sources')
  const flags = Object.fromEntries([...container.querySelectorAll('.vpa-flag')].map((each) => [each.querySelector('.vpa-flag-label').firstChild.textContent, [each.querySelector('.vpa-flag-pct').textContent, each.querySelector('.vpa-flag-desc').textContent]]))
  return { container, flags, text: (selector) => container.querySelector(selector)?.textContent }
}

beforeEach(() => {
  localStorage.clear()
  services.dashboard.mockResolvedValue({ votes: VOTES, complete: false })
  services.donations.mockResolvedValue({ donors: [] })
  services.correlation.mockResolvedValue([])
})
afterEach(cleanup)

describe('the voting analysis', () => {
  it('says what each number counts, over which votes, and what it goes by', async () => {
    const { container, flags, text } = await open(SANDERS)
    expect(text('.vpa-covers')).toBe(`The newest 60 recorded votes as of ${recordDate(new Date())}, all of Dec 20, 2026. Only a yes or a no can be compared, and only when most Democrats voted one way.`)
    expect(text('.vpa-score-label')).toBe('98% of 59 yes or no votes went as expected')
    // No donors are known here, so nothing is said about them.
    expect(text('.vpa-score-caption')).toBe('What to expect is how most Democrats voted. This looks back and is our own estimate. It is no forecast and no grade.')
    expect(flags).toEqual({
      'Against most Democrats': ['2%', '1 of 59 yes or no votes. Most often about Sports and Recreation (1 of 58).'],
      'Against how their state leans': ['2%', '1 of 59 yes or no votes went against the way their state voted for president in 2024.'],
      'Same way on donors’ industries': ['No data', 'We know the industry of none of their donors.'],
    })
    expect(container.textContent).not.toMatch(/signal|margin|unlabeled|crossover/i)
  })

  it('names the vote, how they and most of the party voted, and the count', async () => {
    const { container } = await open(SANDERS)
    const [withMost, against] = [...container.querySelectorAll('.vpa-notable-col')].map((column) => [column.querySelector('h4').textContent, ...[...column.querySelectorAll('li')].map((item) => [...item.children].map((part) => part.textContent))])
    expect(withMost.slice(0, 3)).toEqual(['With Most Democrats', ['On the Nomination', 'Peter A. Feldman, of the District of Columbia', 'Voted yes, like most Democrats.', '50 yes, 50 no · Roll 2 · Dec 20, 2026'],
      ['Protect College Sports Act', 'On the Cloture Motion', 'Voted yes, like most Democrats.', '50 yes, 50 no · Roll 4 · Dec 20, 2026']])
    expect(against).toEqual(['Against Most Democrats', ['Protect College Sports Act', 'On the Cloture Motion', 'Voted no. Most Democrats voted yes.', '50 yes, 50 no · Roll 1 · Dec 20, 2026']])
  })

  it('gives a vote without a bill its question and what it was about', async () => {
    services.dashboard.mockResolvedValue({ votes: VOTES.map((each) => ({ ...each, ...NOMINATION })), complete: true })
    const { container, text } = await open(SANDERS)
    expect(text('.vpa-covers')).toMatch(/^All 60 recorded votes/)
    expect(text('.vpa-notable-item')).toMatch(/^On the NominationPeter A\. Feldman, of the District of ColumbiaVoted yes/)
    expect(container.textContent).not.toMatch(/without a title/)
  })

  it('compares an independent without a caucus with nobody', async () => {
    const { container, flags, text } = await open({ bioguideId: 'K000401', party: 'Independent', state: 'CA', district: 3, chamber: 'house', directOrderName: 'Kevin Kiley' })
    const nobody = 'An independent, and no party caucus is on record, so there is no party to compare with.'
    expect(text('.vpa-score-block')).toBe('There is too little to compare these votes with.')
    expect(flags).toMatchObject({ 'Against most of their party': ['No data', nobody], 'Against how their district leans': ['No data', nobody] })
    expect(container.querySelector('.vpa-notable')).toBeNull()
  })

  it('promises them no comparison with a party either', () => {
    render(<VotingPatternAnalysis member={{ bioguideId: 'K000401', party: 'Independent', state: 'CA', district: 3, chamber: 'house' }} />)
    expect(document.querySelector('.vpa-teaser').textContent).toMatch(/no party caucus/)
    expect(document.querySelector('.vpa-teaser').textContent).not.toMatch(/closest votes|same way as most/)
  })

  // Pelosi's first term, in 1987, was in another district.
  it('goes by the seat that a member holds now', async () => {
    const terms = [{ district: 5 }, { district: 11 }]
    const { flags } = await open({ bioguideId: 'P000197', party: 'Democratic', state: 'CA', district: 11, chamber: 'house', terms, directOrderName: 'Nancy Pelosi' })
    expect(flags['Against how their district leans'][1]).toBe('1 of 59 yes or no votes went against the way their district voted for president in 2024.')
    cleanup()
    // Without one, the state is not their district.
    const unknown = await open({ bioguideId: 'P000198', party: 'Democratic', state: 'CA', district: null, chamber: 'house', terms, directOrderName: 'Nancy Pelosi' })
    expect(unknown.flags['Against how their district leans']).toEqual(['No data', 'We do not have the 2024 vote for president of this district.'])
  })

  it('says why there is nothing about the donors’ industries', async () => {
    const said = async () => { localStorage.clear(); const { flags } = await open(SANDERS); cleanup(); return flags['Same way on donors’ industries'][1] }
    services.donations.mockResolvedValue({ cycle: 2026, donors: [{ name: 'A', employer: 'GOOGLE', totalAmount: 1, entityType: 'IND' }] })
    expect(await said()).toBe('None of these votes was a yes or a no about the industries of their largest named donors in the 2026 election cycle.')
    services.donations.mockResolvedValue(null)
    expect(await said()).toBe('We could not read who gave to this member’s campaign.')
  })

  it('says nothing about the party when it could not be read how it voted', async () => {
    services.dashboard.mockResolvedValue({ votes: VOTES, complete: true, splitsMissing: 59 })
    render(<VotingPatternAnalysis member={SANDERS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Analyze voting patterns' }))
    expect(await screen.findByText('How other Democrats voted could not be read just now. Try again in a moment.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  // The newest votes can be a day ahead of the counts of the parties.
  it('leaves out the votes on which the parties are not known yet, and says so', async () => {
    services.dashboard.mockResolvedValue({ votes: VOTES.map((each, i) => (i < 2 ? { ...each, roll_call_stats: null } : each)), complete: true, splitsMissing: 2 })
    const { text } = await open(SANDERS)
    expect(text('.vpa-covers')).toMatch(/How the parties voted is not known yet for 2 of them, so those are left out\.$/)
    expect(text('.vpa-score-label')).toMatch(/ of 5[78] yes or no votes went as expected$/)
  })

  it('is made anew when the member has changed party or seat', async () => {
    await open(SANDERS)
    cleanup()
    render(<VotingPatternAnalysis member={{ ...SANDERS, chamber: 'house', district: 1 }} />)
    expect(screen.getByRole('button', { name: 'Analyze voting patterns' })).toBeInTheDocument()
  })

  it('is made anew after a day, because votes come in every night', async () => {
    await open(SANDERS)
    cleanup()
    render(<VotingPatternAnalysis member={SANDERS} />)
    expect(screen.getByText('Methodology and data sources')).toBeInTheDocument()
    cleanup()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 25 * 60 * 60 * 1000 })
    render(<VotingPatternAnalysis member={SANDERS} />)
    vi.useRealTimers()
    expect(screen.getByRole('button', { name: 'Analyze voting patterns' })).toBeInTheDocument()
  })
})
