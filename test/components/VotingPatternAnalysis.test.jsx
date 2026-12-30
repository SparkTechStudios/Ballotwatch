// Value: protects=what the voting analysis on a member's page says; fails_when=a number has no plain words, names something that was not used, an independent is
//   compared with themselves, or a vote without a bill has no name; why_new=it said "Signal Agreement" and "margin 0" until December 27, 2026; seam=the mocked services
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const services = vi.hoisted(() => ({ dashboard: vi.fn(), donations: vi.fn() }))
vi.mock('../../src/services/supabaseVotes', () => ({ getMemberDashboardData: services.dashboard }))
vi.mock('../../src/services/donations', async (original) => ({ ...await original(), getDonationsByPoliticianName: services.donations }))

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

const open = async (member, donations) => {
  const { container } = render(<VotingPatternAnalysis member={member} donations={donations} donationsAnswer={{ current: Promise.resolve(donations) }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Analyze voting patterns' }))
  await screen.findByText('Methodology and data sources')
  const flags = Object.fromEntries([...container.querySelectorAll('.vpa-flag')].map((each) => [each.querySelector('.vpa-flag-label').firstChild.textContent, [each.querySelector('.vpa-flag-pct').textContent, each.querySelector('.vpa-flag-desc').textContent]]))
  return { container, flags, text: (selector) => container.querySelector(selector)?.textContent }
}

beforeEach(() => {
  localStorage.clear()
  services.dashboard.mockResolvedValue({ votes: VOTES, complete: false })
  services.donations.mockResolvedValue({ donors: [] })
})
afterEach(cleanup)

describe('the voting analysis', () => {
  it('says what each number counts, over which votes, and what it goes by', async () => {
    const { container, flags, text } = await open(SANDERS)
    expect(text('.vpa-covers')).toBe(`The newest 60 recorded votes as of ${recordDate(new Date())}, all of Dec 20, 2026. Only a yes or a no can be compared.`)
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
    cleanup()
    // Vermont elects one member of the House, as a whole.
    const vermont = await open({ bioguideId: 'B001318', party: 'Democratic', state: 'VT', district: null, chamber: 'house', directOrderName: 'Becca Balint' })
    expect(vermont.flags['Against how their state leans'][1]).toBe('1 of 59 yes or no votes went against the way their state voted for president in 2024.')
  })

  it('says why there is nothing about the donors’ industries', async () => {
    const said = async () => { localStorage.clear(); const { flags } = await open(SANDERS); cleanup(); return flags['Same way on donors’ industries'][1] }
    services.donations.mockResolvedValue({ cycle: 2026, donors: [{ name: 'A', employer: 'GOOGLE', totalAmount: 1, entityType: 'IND' }] })
    expect(await said()).toBe('None of these votes was a yes or a no about topics of the industries of their largest named donors in the 2026 election cycle.')
    services.donations.mockResolvedValue(null)
    expect(await said()).toBe('We could not read who gave to this member’s campaign.')
    expect(services.donations).toHaveBeenLastCalledWith('Bernard Sanders', 'VT', { left: undefined })
    // An analysis without the donors is not kept.
    expect(Object.keys(localStorage).filter((key) => key.startsWith('vpa_S'))).toEqual([])
    localStorage.clear()
    await open({ ...SANDERS, currentMember: false, terms: [{ congress: 118, startYear: 2023, endYear: 2025 }, { congress: 117, startYear: 2021 }] })
    expect(services.donations).toHaveBeenLastCalledWith('Bernard Sanders', 'VT', { left: 2025 })
    cleanup()
    // Whoever is retired or works for somebody we do not know is no industry, however much they gave.
    services.donations.mockResolvedValue({ cycle: 2026, donors: [{ name: 'A', employer: 'ACME', totalAmount: 9, entityType: 'IND' }] })
    expect(await said()).toBe('We know the industry of none of their donors.')
  })

  // The page can show the race for the Senate while the one for the House cannot be read, and the other way round an hour later.
  it('goes by the donors of the campaign on the page, and never keeps those of another one', async () => {
    const campaign = (id, change) => ({ candidate: { id }, cycle: 2026, donors: [{ name: 'A', employer: 'ACME', totalAmount: 9, entityType: 'IND' }], ...change })
    const kept = () => Object.keys(localStorage).filter((key) => key.startsWith('vpa_S')).length
    const about = 'Same way on donors’ industries'
    services.donations.mockClear()
    // What the page has is not asked for again.
    expect((await open(SANDERS, campaign('S1'))).flags[about][1]).toBe('We know the industry of none of their donors.')
    expect([services.donations.mock.calls.length, kept()]).toEqual([0, 1])
    cleanup()
    // It is there again with the same campaign, or while the page has none yet, and not with another race or cycle.
    const { rerender } = render(<VotingPatternAnalysis member={SANDERS} />)
    const isThere = () => screen.queryByText('Methodology and data sources') !== null
    const seen = [null, campaign('S1'), campaign('H1'), campaign('S1', { cycle: 2024 }), campaign('S1')].map((donations) => { rerender(<VotingPatternAnalysis member={SANDERS} donations={donations} />); return isThere() })
    expect(seen).toEqual([true, true, false, false, true])
    cleanup()
    // The choice between two races was not sure.
    localStorage.clear()
    await open(SANDERS, campaign('S1', { isUnsure: true }))
    expect(kept()).toBe(0)
    cleanup()
    // The page is without the donors. The second try can bring them, or another race.
    const without = campaign('S1', { totalRaised: 5, donors: [], dataUnavailable: true })
    for (const [answer, says, count] of [
      [campaign('S1'), 'We know the industry of none of their donors.', 1], [campaign('H1'), 'We could not read who gave to this member’s campaign.', 0],
      [without, 'We could not read who gave to this member’s campaign.', 0],
    ]) {
      localStorage.clear()
      services.donations.mockResolvedValue(answer)
      expect([(await open(SANDERS, without)).flags[about][1], kept()]).toEqual([says, count])
      cleanup()
    }
  })

  it('waits for the campaign of the page when somebody asks before that is there', async () => {
    services.donations.mockClear()
    let answer
    const donationsAnswer = { current: new Promise((resolve) => { answer = resolve }) }, donations = { candidate: { id: 'S1' }, cycle: 2026, donors: [] }
    const { rerender } = render(<VotingPatternAnalysis member={SANDERS} donationsAnswer={donationsAnswer} />)
    fireEvent.click(screen.getByRole('button', { name: 'Analyze voting patterns' }))
    await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
    expect(screen.queryByText('Methodology and data sources')).toBeNull()
    rerender(<VotingPatternAnalysis member={SANDERS} donations={donations} donationsAnswer={donationsAnswer} />)
    answer(donations)
    expect(await screen.findByText('Methodology and data sources')).toBeInTheDocument()
    expect(services.donations).not.toHaveBeenCalled()
  })

  // Fry's votes arrive when Tedford is on the page.
  it('goes by the donors of the member whom it was asked about, also when another one is on the page by then', async () => {
    const campaign = (id) => ({ candidate: { id }, cycle: 2026, donors: [] }), donationsAnswer = { current: Promise.resolve(campaign('FRY')) }
    let votes
    services.dashboard.mockReturnValueOnce(new Promise((resolve) => { votes = resolve }))
    const { unmount } = render(<VotingPatternAnalysis member={SANDERS} donationsAnswer={donationsAnswer} />)
    fireEvent.click(screen.getByRole('button', { name: 'Analyze voting patterns' }))
    donationsAnswer.current = Promise.resolve(campaign('TEDFORD'))
    unmount()
    votes({ votes: VOTES, complete: false })
    const kept = () => Object.keys(localStorage).filter((key) => key.startsWith('vpa_S')).map((key) => JSON.parse(localStorage.getItem(key)).campaign)
    await waitFor(() => expect(kept()).toEqual(['FRY 2026']))
  })

  it('says nothing about the party when it could not be read how it voted', async () => {
    services.dashboard.mockResolvedValue({ votes: VOTES.slice(0, 40), complete: true, splitsMissing: 39 })
    const few = render(<VotingPatternAnalysis member={SANDERS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Analyze voting patterns' }))
    expect(await screen.findByText(/^The analysis needs at least 50 recorded votes\. Bernard Sanders has 40 so far/)).toBeInTheDocument()
    few.unmount()
    services.dashboard.mockResolvedValue({ votes: VOTES, complete: true, splitsMissing: 59 })
    render(<VotingPatternAnalysis member={SANDERS} />)
    fireEvent.click(screen.getByRole('button', { name: 'Analyze voting patterns' }))
    expect(await screen.findByText('How other Democrats voted could not be read just now. Try again in a moment.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('leaves no older analysis under the message that it could not be read', async () => {
    const { container } = await open(SANDERS)
    services.dashboard.mockResolvedValue({ votes: VOTES, complete: true, splitsMissing: 59 })
    fireEvent.click(screen.getByRole('button', { name: 'Re-run analysis' }))
    expect(await screen.findByText('How other Democrats voted could not be read just now. Try again in a moment.')).toBeInTheDocument()
    expect(container.querySelector('.vpa-content')).toBeNull()
    services.dashboard.mockResolvedValue({ votes: VOTES, complete: true })
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('Methodology and data sources')
  })

  // The newest votes can be a day ahead of the counts of the parties.
  it('leaves out the votes on which the parties are not known yet, and says so', async () => {
    services.dashboard.mockResolvedValue({ votes: VOTES.map((each, i) => (i < 2 ? { ...each, roll_call_stats: null } : each)), complete: true, splitsMissing: 2 })
    const { text, flags } = await open(SANDERS)
    expect(text('.vpa-covers')).toMatch(/Only a yes or a no can be compared\.$/)
    expect(text('.vpa-score-label')).toBe('100% of 57 yes or no votes went as expected')
    expect(text('.vpa-score-caption')).toMatch(/ 2 more are left out, because there is nothing to go by\. This looks back/)
    expect(flags['Against most Democrats']).toEqual(['0%', '0 of 57 yes or no votes. 2 more are left out here: most Democrats did not vote one way, or how they voted is not known yet.'])
    expect(flags['Against how their state leans'][1]).toBe('0 of 57 yes or no votes went against the way their state voted for president in 2024, with the same ones left out.')
  })

  // On an even split the donors' industries say what to expect, so each number has votes of its own.
  it('says for each number which votes are in it', async () => {
    const about = (policy_area, position, split) => ({ position, bill_id: `119-${policy_area}`, bill: { id: `119-${policy_area}`, title: 'A bill', policy_area }, ...(split !== undefined && { roll_call_stats: split }) })
    const even = { dem_yea: 20, dem_nay: 20, rep_yea: 0, rep_nay: 50 }
    services.donations.mockResolvedValue({ cycle: 2026, donors: ['HOSPITAL', 'BANK OF AMERICA'].map((employer, i) => ({ name: `D${i}`, employer, totalAmount: 1000, entityType: 'IND' })) })
    services.dashboard.mockResolvedValue({ complete: true, splitsMissing: 1, votes: [
      ...Array.from({ length: 30 }, (_, i) => vote(i, 'Yea', about('Health', 'Yea', i === 0 ? even : i === 1 ? null : undefined))),
      ...Array.from({ length: 10 }, (_, i) => vote(100 + i, 'Yea', about('Finance and Financial Sector', i < 7 ? 'Yea' : 'Nay'))),
      ...Array.from({ length: 10 }, (_, i) => vote(200 + i, 'Yea', about('Economics and Public Finance', i % 2 ? 'Yea' : 'Nay'))),
      ...Array.from({ length: 5 }, (_, i) => vote(300 + i, 'Yea', { bill: null, roll_call_stats: even })),
    ] })
    const { text, flags } = await open(SANDERS)
    expect(text('.vpa-score-label')).toBe('84% of 50 yes or no votes went as expected')
    expect(text('.vpa-score-caption')).toMatch(/ 5 more are left out, because there is nothing to go by\. This looks back/)
    expect(text('.vpa-score-caption')).toMatch(/^What to expect is how most Democrats voted, and for 2 of these votes, on which that is no help, how this member usually votes/)
    expect(flags['Against most Democrats'][1]).toMatch(/^8 of 48 yes or no votes\. .* 7 more are left out here:/)
    // 30 of 30 and 7 of 10. The topic with five yes and five no says nothing, and is not added to the other topic of the same industry.
    expect(flags['Same way on donors’ industries']).toEqual(['93%', '37 of 40 votes about topics of the industries of their largest named donors in the 2026 election cycle went the way this member usually votes on that topic. 10 more are left out: too few on their topic, or as many yes as no.'])
    cleanup()
    localStorage.clear()
    services.dashboard.mockResolvedValue({ complete: true, votes: Array.from({ length: 50 }, (_, i) => vote(i, 'Yea', about('Health', i % 2 ? 'Yea' : 'Nay'))) })
    expect((await open(SANDERS)).flags['Same way on donors’ industries']).toEqual(['No data', '50 yes or no votes were about topics of the industries of their largest named donors in the 2026 election cycle: too few, or on a topic as many yes as no, so there is nothing to say.'])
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
