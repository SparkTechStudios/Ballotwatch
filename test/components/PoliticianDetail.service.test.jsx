import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import fixture from '../fixtures/memberService.json'

// The member page after React starts. What it says about who serves has to be
// what the served page, the record card and the iPhone app say: the rows and
// the sentences come from the cases they all share.

const { details, terms, donations, analysis } = vi.hoisted(() => ({ details: vi.fn(), terms: vi.fn(), donations: vi.fn(async () => null), analysis: vi.fn(() => null) }))
vi.mock('../../src/services/congress', () => ({ getMemberDetails: details }))
vi.mock('../../src/services/memberTerms', () => ({ getAllTermsForMember: terms }))
vi.mock('../../src/services/donations', async (original) => ({ ...await original(), getDonationsByPoliticianName: donations }))
vi.mock('../../src/services/supabaseVotes', () => ({ getMemberDashboardData: async () => null }))
vi.mock('../../src/services/memberRecord', () => ({ getMemberFaqFacts: async () => null }))
vi.mock('../../src/services/myMembers', () => ({ findMembersForAddress: vi.fn(), getMemberContact: vi.fn() }))
vi.mock('../../src/services/district', () => ({ memberListNote: () => '' }))
vi.mock('../../src/components/VoteDashboard', () => ({ default: () => <p>every vote</p> }))
vi.mock('../../src/components/VotingRecordSummary', () => ({ default: () => null }))
vi.mock('../../src/components/VotingPatternAnalysis', () => ({ default: (props) => analysis(props) }))

import PoliticianDetail from '../../src/components/PoliticianDetail'

const office = { addressInformation: { officeAddress: '1 Test Office Building', phoneNumber: '(202) 555-0100' }, officialWebsiteUrl: 'https://office.example.gov/' }
const congressTerm = (chamber, congress, stateCode, district) => ({ chamber: chamber === 'senate' ? 'Senate' : 'House of Representatives', congress, stateCode, district, startYear: 1789 + (congress - 1) * 2 })
// Congress.gov's answer for each member, still calling every one of them current, with an office.
const PEOPLE = {
  'Lindsey Graham': { id: 'G000359', last: 'Graham', party: 'Republican', state: 'South Carolina', term: congressTerm('senate', 119, 'SC') },
  'Jon Husted': { id: 'H001104', last: 'Husted', party: 'Republican', state: 'Ohio', term: congressTerm('senate', 119, 'OH') },
  'Sherrod Brown': { id: 'B000944', last: 'Brown', party: 'Democratic', state: 'Ohio', term: congressTerm('senate', 119, 'OH') },
  'Kevin Hern': { id: 'H001082', last: 'Hern', party: 'Republican', state: 'Oklahoma', term: congressTerm('senate', 119, 'OK') },
  'Eleanor Holmes Norton': { id: 'N000147', last: 'Norton', party: 'Democratic', state: 'District of Columbia', term: congressTerm('house', 119, 'DC') },
  'Dina Titus': { id: 'T000468', last: 'Titus', party: 'Democratic', state: 'Nevada', term: congressTerm('house', 119, 'NV', 1) },
  'Matt Gaetz': { id: 'G000578', last: 'Gaetz', party: 'Republican', state: 'Florida', term: congressTerm('house', 119, 'FL', 1) },
}

const caseNamed = (start) => fixture.cases.find((c) => c.name.startsWith(start))
async function open(name, { rows, now, expect: _ }, answer = {}) {
  const person = PEOPLE[name]
  vi.setSystemTime(new Date(now))
  terms.mockResolvedValue(rows)
  details.mockResolvedValue({
    bioguideId: person.id, directOrderName: name, lastName: person.last, state: person.state, birthYear: '1950', currentMember: true,
    partyHistory: [{ partyName: person.party }], terms: [person.term], url: `https://www.congress.gov/member/${person.id}`, ...office, ...answer,
  })
  const { container } = render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[`/politician/${person.id}`]}>
        <Routes><Route path="/politician/:bioguideId" element={<PoliticianDetail />} /></Routes>
      </MemoryRouter>
    </HelmetProvider>,
  )
  await screen.findByRole('heading', { level: 1, name })
  const text = (selector) => container.querySelector(selector)?.textContent ?? null
  const fact = (label) => [...container.querySelectorAll('.pol-meta-grid > div')].find((d) => d.querySelector('dt').textContent === label)?.querySelector('dd').textContent ?? null
  const history = [...container.querySelectorAll('.pol-tenure-item')].map((item) => [...item.children].map((c) => c.textContent).join(' | '))
  return { container, seat: text('.pol-kicker').replace(/What does.*$/, '').replace('?', ''), service: text('.pol-standfirst'), fact, history, all: container.textContent }
}
const schema = () => waitFor(() => {
  const person = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)).flat().find((s) => s['@type'] === 'Person')
  expect(person).toBeTruthy()
  return person
})

/** Everything that says "they serve" or "they answer mail". */
function expectNoOffice({ container, all, fact }) {
  expect(screen.queryByRole('button', { name: /^Write to/ })).toBeNull()
  expect(container.querySelector('#tell-your-rep')).toBeNull()
  expect(screen.queryByRole('link', { name: 'Official website' })).toBeNull()
  expect(container.querySelector('a[href^="tel:"]')).toBeNull()
  expect([fact('Office'), fact('Phone')]).toEqual([null, null])
  expect(all).not.toMatch(/Current term|Serving since|to present/)
  expect(all).not.toMatch(/\b(died|death|deceased|passed away|resigned|late (senator|representative))\b/i)
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
afterEach(() => { cleanup(); vi.useRealTimers(); document.head.innerHTML = '' })

describe('the page of somebody who left', () => {
  it.each([
    ['Lindsey Graham', 'Lindsey Graham left', 'Former U.S. Senator for South Carolina · Republican', 'Served from 1995 to July 11, 2026.', '1995 to 2026 · 1 term', '2025 to July 11, 2026 | 119th Congress | Senate · R · SC'],
    ['Jon Husted', 'Jon Husted joined', 'Former U.S. Senator for Ohio · Republican', 'Served from 2025 to December 15, 2026.', '2025 to 2026 · 1 term', 'January 21, 2025 to December 15, 2026 | 119th Congress | Senate · R · OH'],
  ])('%s', async (name, which, seat, service, inOffice, last) => {
    const page = await open(name, caseNamed(which), { deathYear: '2026' })
    expect(page.seat).toBe(seat)
    expect(page.service).toBe(service)
    expect(page.fact('In office')).toBe(inOffice)
    expect(page.history.at(-1)).toBe(last)
    expect(page.container.querySelectorAll('.pol-tenure-item:not(.pol-tenure-past)')).toHaveLength(0)
    expectNoOffice(page)
    expect(await schema()).toMatchObject({ name })
    expect(await schema()).not.toHaveProperty('jobTitle')
    expect(await schema()).not.toHaveProperty('affiliation')
    // The record itself stays, and so do the links to it.
    expect(page.all).toContain('every vote')
    expect(screen.getByRole('link', { name: 'Record in 60 seconds' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Congress.gov' })).toBeTruthy()
  })
})

describe('the page of somebody who serves', () => {
  it('says so after a break, and counts only real service', async () => {
    const page = await open('Sherrod Brown', caseNamed('Sherrod Brown'))
    expect(page.seat).toBe('U.S. Senator for Ohio · Democrat')
    expect(page.service).toBe('Serving since December 15, 2026. Served before from 1993 to 2025.')
    expect(page.fact('In office')).toBe('1993 to 2025, since 2026 · 1 term')
    expect(page.history.slice(-2)).toEqual([
      '2023 to 2025 | 118th Congress | Senate · D · OH',
      'Since December 15, 2026 | 119th Congress | Current term',
    ])
    expect(screen.getByRole('button', { name: 'Write to Senator Brown' })).toBeTruthy()
    expect(await schema()).toMatchObject({ jobTitle: 'U.S. Senator' })
  })

  it('has the real days for a move to the other chamber', async () => {
    const page = await open('Kevin Hern', caseNamed('Kevin Hern'))
    expect(page.seat).toBe('U.S. Senator for Oklahoma · Republican')
    expect(page.history.slice(-2)).toEqual([
      '2025 to November 30, 2026 | 119th Congress | House · R · OK-1',
      'Since November 30, 2026 | 119th Congress | Current term',
    ])
  })

  it('has the right title and place for a delegate', async () => {
    const page = await open('Eleanor Holmes Norton', caseNamed('Eleanor Holmes Norton, a delegate'))
    expect(page.seat).toBe('U.S. Delegate for the District of Columbia · Democrat')
    expect(page.fact('State')).toBe('District of Columbia (DC)')
    expect(page.history.at(-2)).toBe('2023 to 2025 | 118th Congress | House · D · DC')
    expect(page.all).not.toMatch(/DC-0|DC-AL|U\.S\. Representative|Representative Norton|Rep\. /)
    expect(await schema()).toMatchObject({ jobTitle: 'U.S. Delegate' })
    expect(screen.getByRole('button', { name: 'Write to Delegate Norton' })).toBeTruthy()
  })

  it('is as it was without a break', async () => {
    const page = await open('Dina Titus', { ...caseNamed('Dina Titus'), rows: caseNamed('Dina Titus').rows.filter((r) => r.congress >= 113) })
    expect(page.seat).toBe('U.S. Representative for Nevada’s 1st district · Democrat'.replace('’', "'"))
    expect(page.service).toBe('Serving since 2013, 13 years in Congress.')
    expect(page.fact('State')).toMatch(/^Nevada \(NV-1\)/)
    expect(page.fact('Chamber')).toBe('House of Representatives, 119th Congress')
    expect(page.fact('Office')).toBe('1 Test Office Building')
    expect(page.fact('Phone')).toBe('(202) 555-0100')
    expect(screen.getByRole('link', { name: 'Official website' })).toBeTruthy()
    expect(page.history.at(-1)).toBe('Since 2025 | 119th Congress | Current term')
  })
})

describe('the page while nobody can say', () => {
  it('says so in the first hours of a Congress, and offers no office', async () => {
    const page = await open('Dina Titus', caseNamed('After noon, the import ran with a list that has no new terms yet: Dina Titus'))
    expect(page.seat).toBe('U.S. House, Nevada · Democrat')
    expect(page.service).toBe('The 120th Congress began January 3, 2027. We are still updating who serves in it.')
    expect(page.all).not.toMatch(/[Ff]ormer/)
    expect(page.history.at(-1)).toBe('2025 to 2027 | 119th Congress | House · D · NV-1')
    expectNoOffice(page)
    expect(await schema()).not.toHaveProperty('jobTitle')
  })

  it('goes by Congress.gov for the office, and claims nothing itself, when our terms cannot be read', async () => {
    const page = await open('Dina Titus', { rows: [], now: '2026-12-25T15:00:00Z' })
    expect(page.seat).toBe("U.S. House, Nevada's 1st district · Democrat")
    expect(page.service).toBeNull()
    expect(page.all).not.toMatch(/[Ff]ormer|Serving|Current term/)
    expect(screen.getByRole('button', { name: 'Write to Representative Titus' })).toBeTruthy()
    cleanup()
    expectNoOffice(await open('Dina Titus', { rows: [], now: '2026-12-25T15:00:00Z' }, { currentMember: false }))
    cleanup()
    // Its last term is from the old Congress.
    expectNoOffice(await open('Dina Titus', { rows: [], now: '2027-01-03T18:00:00Z' }))
  })

  it('makes no claim about a row no list stands behind', async () => {
    const page = await open('Matt Gaetz', caseNamed('Matt Gaetz'), { currentMember: false })
    expect(page.seat).toBe("U.S. House, Florida's 1st district · Republican")
    expect(page.service).toBeNull()
    expect(page.history.at(-1)).toBe('119th Congress | House · R · FL')
    expectNoOffice(page)
    // Whose campaign it is goes by another rule for somebody who has left.
    expect(donations).toHaveBeenLastCalledWith('Matt Gaetz', 'FL', { left: 2027 })
    cleanup()
    await open('Dina Titus', caseNamed(fixture.cases[0].name))
    expect(donations).toHaveBeenLastCalledWith('Dina Titus', expect.any(String), { left: undefined })
  })
})

describe('the page around a change that the dates do not have yet', () => {
  const row = (congress, term_end, seat) => ({ congress, term_start: `${1789 + (congress - 1) * 2}-01-03`, term_end, chamber: 'house', state: 'AL', district: '1', party: 'R', source: 'congress_gov+congress_legislators', ...seat })
  const now = '2027-01-03T21:00:00Z'

  it('does not call somebody former who votes again after two years', async () => {
    PEOPLE['Jerry L. Carl'] = { id: 'C001054', last: 'Carl', party: 'Republican', state: 'Alabama', term: congressTerm('house', 120, 'AL', 1) }
    const gone = [row(118, '2025-01-03')]
    const back = await open('Jerry L. Carl', { rows: Object.assign([...gone], { lastVote: '2027-01-03' }), now })
    expect(back.seat).toBe("U.S. House, Alabama's 1st district · Republican")
    expect(back.fact('Chamber')).toBe('House of Representatives, 120th Congress')
    cleanup()
    expect((await open('Jerry L. Carl', { rows: Object.assign([...gone], { lastVote: null }), now }, { currentMember: false })).seat).toMatch(/^Former U\.S\. Representative/)
  })

  it('says so when it could not check whether somebody left', async () => {
    const page = await open('Jon Husted', { rows: Object.assign([], { unread: true }), now: '2026-12-25T15:00:00Z' })
    expect(page.service).toBe('We could not check just now whether Jon Husted is in office.')
    cleanup()
    const former = await open('Jon Husted', { rows: Object.assign([], { unread: true }), now: '2026-12-25T15:00:00Z' }, { currentMember: false })
    expect(former.service).toBe('We could not check just now whether Jon Husted is in office.')
    expect(former.all).not.toMatch(/Former|Write to/)
  })

  it('drops the office of the Congress before at noon on January 3, and finds the new one', async () => {
    PEOPLE['Barry Moore'] = { id: 'M001212', last: 'Moore', party: 'Republican', state: 'Alabama', term: congressTerm('house', 119, 'AL', 1) }
    const page = await open('Barry Moore', { rows: [row(119, null)], now: '2027-01-03T16:59:59Z' })
    expect(page.all).toContain('Write to Representative Moore')
    terms.mockResolvedValue([row(119, '2027-01-03'), row(120, null, { chamber: 'senate', district: null })])
    vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(page.container.textContent).not.toContain('Write to Representative Moore')
    fireEvent.click(await screen.findByRole('button', { name: 'Write to Senator Moore' }))
    expect(screen.getByRole('textbox', { name: /Your message/ }).value).toMatch(/^Dear Senator Moore,/)
  })

  it('leaves a letter that is being written alone at that moment', async () => {
    PEOPLE['Katie Boyd Britt'] = { id: 'B001319', last: 'Britt', party: 'Republican', state: 'Alabama', term: congressTerm('senate', 119, 'AL') }
    const senator = { chamber: 'senate', district: null }
    await open('Katie Boyd Britt', { rows: [row(119, null, senator)], now: '2027-01-03T16:59:59Z' })
    fireEvent.click(screen.getByRole('button', { name: 'Write to Senator Britt' }))
    const box = () => screen.getByRole('textbox', { name: /Your message/ })
    fireEvent.change(box(), { target: { value: 'My own words' } })
    terms.mockClear()
    vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(terms).toHaveBeenCalledTimes(1))
    expect(box().value).toBe('My own words')
  })

  it('shows nothing of an answer from before noon that comes after the new one', async () => {
    let late
    vi.setSystemTime(new Date('2027-01-03T16:59:59Z'))
    const moore = (term) => ({ bioguideId: 'M001212', directOrderName: 'Barry Moore', lastName: 'Moore', state: 'Alabama', currentMember: true, partyHistory: [{ partyName: 'Republican' }], terms: [term] })
    for (const [end, name] of [[(old) => old.resolve(moore(congressTerm('house', 119, 'AL', 1))), 'answers'], [(old) => old.reject(new Error('timeout')), 'fails']]) {
      vi.setSystemTime(new Date('2027-01-03T16:59:59Z'))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      terms.mockResolvedValue([row(119, null)])
      details.mockImplementationOnce(() => new Promise((resolve, reject) => { late = { resolve, reject } }))
      const { container } = render(<HelmetProvider><MemoryRouter initialEntries={['/politician/M001212']}><Routes><Route path="/politician/:bioguideId" element={<PoliticianDetail />} /></Routes></MemoryRouter></HelmetProvider>)
      terms.mockResolvedValue([row(119, '2027-01-03'), row(120, null, { chamber: 'senate', district: null })])
      details.mockResolvedValue(moore(congressTerm('senate', 120, 'AL')))
      vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
      act(() => { document.dispatchEvent(new Event('visibilitychange')) })
      await screen.findByRole('button', { name: 'Write to Senator Moore' })
      await act(async () => { end(late) })
      expect(container.querySelector('.pol-kicker').textContent, name).toMatch(/^U\.S\. Senator for Alabama/)
      cleanup()
    }
  })

  it('never shows one member at the address of another, whatever fails at noon', async () => {
    const person = (id, name) => ({ bioguideId: id, directOrderName: name, state: 'Alabama', currentMember: true, terms: [congressTerm('senate', 119, 'AL')] })
    vi.setSystemTime(new Date('2027-01-03T16:59:59Z'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    terms.mockResolvedValue([row(119, null)])
    let answer
    details.mockResolvedValueOnce(person('M001212', 'Barry Moore')).mockImplementationOnce(() => new Promise((resolve) => { answer = resolve })).mockRejectedValue(new Error('timeout'))
    const Pages = () => { const go = useNavigate(); return <><button type="button" onClick={() => go('/politician/B001319')}>next</button><PoliticianDetail /></> }
    render(<HelmetProvider><MemoryRouter initialEntries={['/politician/M001212']}><Routes><Route path="/politician/:bioguideId" element={<Pages />} /></Routes></MemoryRouter></HelmetProvider>)
    await screen.findByRole('heading', { level: 1, name: 'Barry Moore' })
    fireEvent.click(screen.getByRole('button', { name: 'next' }))
    vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    expect(screen.getByText('We could not load this profile. Try again.')).toBeTruthy()
    await act(async () => { answer(person('B001319', 'Katie Boyd Britt')) })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Katie Boyd Britt')
  })

  it('opens no letter to somebody who left, also from a direct link', async () => {
    window.history.replaceState(null, '', '#tell-your-rep')
    try {
      expectNoOffice(await open('Lindsey Graham', caseNamed('Lindsey Graham left')))
      expect(screen.queryByRole('textbox')).toBeNull()
    } finally { window.history.replaceState(null, '', window.location.pathname) }
  })

  it('keeps the page when the new Congress cannot be read yet', async () => {
    const page = await open('Barry Moore', { rows: [row(119, null)], now: '2027-01-03T16:59:59Z' })
    details.mockRejectedValue(new Error('timeout'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(page.container.textContent).toContain('We are still updating who serves in it.'))
    expect(page.container.textContent).toContain('Barry Moore')
    expect(page.container.textContent).not.toMatch(/Write to|could not load/)
  })
})

// Value: protects=where a member's money comes from, in true words, and the way to the official record; fails_when=an organization is called a person, or a
//   campaign without a named donor loses the link to the commission; why_new=review of December 27, 2026; seam=the mocked donations
describe('the money of a member', () => {
  // The page reads the member again when a new Congress begins. The race for the House can be read then, and could not be before.
  it('keeps the newest answer about the money, whichever comes last', async () => {
    const answers = []
    donations.mockImplementation(() => new Promise((resolve) => { answers.push(resolve) }))
    const { container } = await open('Dina Titus', { ...caseNamed(fixture.cases[0].name), now: '2027-01-03T16:59:59Z' })
    vi.setSystemTime(new Date('2027-01-03T17:00:01Z'))
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await waitFor(() => expect(answers).toHaveLength(2))
    const seen = () => [container.querySelector('.pol-money-big-number')?.textContent, container.querySelector('.pol-industry-list')?.textContent.includes('Technology'), container.textContent.includes('could not be read just now')]
    await act(async () => { answers[1]({ candidate: { id: 'H1', office: 'House' }, cycle: 2026, totalRaised: 2_000_000, receiptsRead: { people: 1, organizations: 0, committees: 0 }, donors: [{ name: 'DOE, JANE', employer: 'GOOGLE', entityType: 'IND', totalAmount: 1000 }] }) })
    await waitFor(() => expect(seen()).toEqual(['$2,000,000', true, false]))
    await act(async () => { answers[0]({ candidate: { id: 'S1', office: 'Senate' }, cycle: 2026, totalRaised: 1_000_000, donors: [], dataUnavailable: true }) })
    expect(seen()).toEqual(['$2,000,000', true, false])
    expect(container.textContent).not.toContain('Race for the Senate')
    donations.mockReset().mockResolvedValue(null)
  })

  it('says who gave, and keeps the source when nobody is named', async () => {
    const money = (change) => ({ candidate: { id: 'H8CA05035' }, cycle: 2026, totalRaised: 2_467_979, donors: [], receiptsRead: { people: 0, organizations: 0, committees: 0 }, ...change })
    donations.mockResolvedValue(money({ receiptsRead: { people: 100, organizations: 2, committees: 12 }, donors: [{ name: 'A BAND OF INDIANS', entityType: 'ORG', totalAmount: 3500 }, { name: 'DOE, JANE', employer: 'GOOGLE', entityType: 'IND', totalAmount: 1000 }] }))
    let page = await open('Dina Titus', caseNamed(fixture.cases[0].name))
    await screen.findByText(/^The 2 donors with the most under one name/)
    expect(page.container.querySelector('.pol-industry-list .pol-rail-note').textContent).toMatch(/the 100 largest contributions from people and organizations and the 12 largest contributions from other political committees/)
    expect([...page.container.querySelectorAll('.pol-donor-info')].map((each) => each.textContent)).toEqual(['A BAND OF INDIANSOrganization', 'DOE, JANEGOOGLE'])
    expect(page.container.querySelector('.pol-fec-source').textContent).toMatch(/This list adds up/)
    cleanup()
    donations.mockResolvedValue(money())
    page = await open('Dina Titus', caseNamed(fixture.cases[0].name))
    expect((await screen.findByRole('link', { name: 'View full FEC records' })).getAttribute('href')).toBe('https://www.fec.gov/data/candidate/H8CA05035/')
    expect(page.container.querySelector('.pol-fec-source').textContent).toMatch(/^Candidate totals include all authorized committees\.View full/)
    expect(page.container.querySelector('.pol-donors-block')).toBeNull()
    expect(page.container.textContent).not.toContain('could not be read just now')
    cleanup()
    donations.mockResolvedValue(money({ dataUnavailable: true }))
    page = await open('Dina Titus', caseNamed(fixture.cases[0].name))
    await screen.findByText('Who gave could not be read just now. Load the page again in a moment.')
    expect(page.container.querySelector('.pol-money-big-number').textContent).toBe('$2,467,979')
    // Which race it is, when it is not the one for the seat.
    const label = () => [...page.container.querySelectorAll('.pol-section-label')].map((each) => each.textContent).find((each) => each.startsWith('Campaign finance'))
    expect(label()).toBe('Campaign finance · 2026 election cycle')
    for (const [office, says] of [['Senate', 'Campaign finance · 2026 election cycle'], ['House', 'Campaign finance · Race for the House · 2026 election cycle']]) {
      cleanup()
      donations.mockResolvedValue(money({ candidate: { id: 'S6NV00001', office } }))
      page = await open('Dina Titus', caseNamed(fixture.cases[0].name))
      await screen.findByRole('link', { name: 'View full FEC records' })
      expect(label()).toBe(says)
      // The voting analysis goes by the same campaign.
      expect(analysis.mock.lastCall[0].donations.candidate).toEqual({ id: 'S6NV00001', office })
      expect(await analysis.mock.lastCall[0].donationsAnswer.current).toBe(analysis.mock.lastCall[0].donations)
    }
    donations.mockResolvedValue(null)
  })
})
