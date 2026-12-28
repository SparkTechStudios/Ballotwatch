import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { services } = vi.hoisted(() => ({
  services: { getFloorSchedule: vi.fn(), getRecentFloorVotes: vi.fn() },
}))
vi.mock('../../src/lib/supabase', () => ({ supabase: {} }))
vi.mock('../../src/services/floorSchedule', async (importOriginal) => ({
  ...(await importOriginal()), getFloorSchedule: services.getFloorSchedule,
}))
vi.mock('../../src/services/floorVotes', async (importOriginal) => ({
  ...(await importOriginal()), getRecentFloorVotes: services.getRecentFloorVotes,
}))

import { HelmetProvider } from 'react-helmet-async'
import ThisWeekOnFloor, { weekLabel } from '../../src/components/ThisWeekOnFloor'
import ThisWeekPage from '../../src/components/ThisWeekPage'
import { STATIC_PAGES } from '../../api/_lib/staticPages.js'

// These cases are from the 119th Congress. The date stands still, so they hold after January 3, 2027.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T15:00:00Z') })

const SOURCE = 'https://docs.house.gov/floor/Default.aspx?date=2026-09-14'

function item(n, overrides = {}) {
  return {
    id: `2026-09-14:${n}`, label: `H.R. ${n}`, title: `Bill number ${n} Act`, category: 'Suspension',
    categoryType: 'Items that may be considered under suspension of the rules', billId: `119-hr-${n}`,
    billHref: `/bill/119/hr/${n}`, tellRepHref: `/bill/119/hr/${n}#tell-your-rep`, week: '2026-09-14', sourceUrl: SOURCE, vote: null, steps: [],
    ...overrides,
  }
}

const published = (items) => ({
  chamber: 'House',
  senateNote: 'House schedule; the Senate does not publish one in this format.',
  weeks: [
    { week: '2026-09-14', status: 'published', congress: 119, sourceUrl: SOURCE, updatedAt: null, items },
    { week: '2026-09-21', status: 'not_published', congress: null, sourceUrl: SOURCE.replace('14', '21'), updatedAt: null, items: [] },
  ],
})

const VOTES = {
  recordedThrough: '2026-09-18',
  votes: [
    { id: 'house-119-2-301', chamber: 'House', number: 301, question: 'On Passage', description: null, bill: { display: 'H.R. 4795', href: '/bill/119/hr/4795' }, yea: 380, nay: 40, result: 'Passed' },
    { id: 'senate-119-2-500', chamber: 'Senate', number: 500, question: 'On the Cloture Motion', description: 'A nomination', bill: null, yea: null, nay: null, result: null },
  ],
}

const pending = () => new Promise(() => {})

function renderIt(props) {
  return render(<MemoryRouter><ThisWeekOnFloor {...props} /></MemoryRouter>)
}

describe('ThisWeekOnFloor', () => {
  beforeEach(() => {
    services.getFloorSchedule.mockReset()
    services.getRecentFloorVotes.mockReset()
  })
  afterEach(cleanup)

  it('shows skeleton rows and no data rows while loading', () => {
    services.getFloorSchedule.mockReturnValue(pending())
    services.getRecentFloorVotes.mockReturnValue(pending())
    const { container } = renderIt()
    expect(screen.getByRole('heading', { name: 'Coming Up, And Just Decided' })).toBeInTheDocument()
    expect(container.querySelectorAll('.twof-row--skeleton').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.twof-row--scheduled, .twof-row--recorded')).toHaveLength(0)
    expect(screen.getByLabelText('Loading the House floor schedule')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByLabelText('Loading recorded votes')).toBeInTheDocument()
  })

  it('shows the honest empty state when no schedule is published, with no invented rows', async () => {
    services.getFloorSchedule.mockResolvedValue({
      ...published([]),
      weeks: [
        { week: '2026-09-28', status: 'not_published', items: [], sourceUrl: 'https://docs.house.gov/floor/Default.aspx?date=2026-09-28' },
        { week: '2026-10-05', status: 'not_published', items: [], sourceUrl: 'x' },
      ],
    })
    services.getRecentFloorVotes.mockResolvedValue(VOTES)
    const { container } = renderIt()
    expect(await screen.findByText(/No floor schedule published for this week/)).toBeInTheDocument()
    expect(screen.getByText('Sep 28')).toBeInTheDocument()
    expect(container.querySelectorAll('.twof-row--scheduled')).toHaveLength(0)
    expect(screen.getByText('House schedule; the Senate does not publish one in this format.')).toBeInTheDocument()
  })

  it('says the schedule could not be loaded when the service fails', async () => {
    services.getFloorSchedule.mockResolvedValue(null)
    services.getRecentFloorVotes.mockResolvedValue(null)
    const { container } = renderIt()
    expect(await screen.findByText(/couldn’t be loaded/)).toBeInTheDocument()
    expect(await screen.findByText('No recorded votes to show right now.')).toBeInTheDocument()
    expect(container.querySelectorAll('.twof-row--skeleton')).toHaveLength(0)
  })

  it('renders scheduled items up to the limit with bill and tell-your-rep links', async () => {
    services.getFloorSchedule.mockResolvedValue(published([1, 2, 3, 4].map((n) => item(n))))
    services.getRecentFloorVotes.mockResolvedValue(VOTES)
    const { container } = renderIt({ limit: 3 })
    await screen.findByText('H.R. 1')
    expect(container.querySelectorAll('.twof-row--scheduled')).toHaveLength(3)
    expect(screen.getByText('H.R. 1').closest('a')).toHaveAttribute('href', '/bill/119/hr/1')
    expect(screen.getAllByText('Tell your rep before the vote')[0].closest('a')).toHaveAttribute('href', '/bill/119/hr/1#tell-your-rep')
    expect(screen.getAllByText('Suspension')).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Show all 4' })).toBeInTheDocument()
    expect(screen.getAllByText('docs.house.gov')[0]).toHaveAttribute('href', SOURCE)

    await screen.findByText('380 yes, 40 no')
    expect(screen.getByText('Passed')).toBeInTheDocument()
    expect(screen.getByText('House Roll 301').closest('a')).toHaveAttribute('href', '/vote/119/house/2/301')
    // A vote with no trustworthy tally shows no tally or result.
    expect(container.querySelectorAll('.twof-row--recorded')).toHaveLength(2)
    expect(container.querySelectorAll('.twof-tally')).toHaveLength(1)
  })

  // Value: protects=every bill on the House's list can be read here with its result; fails_when=the list ends at the limit;
  //   why_new=58 of the 78 bills of September 14, 2026 had no line on the page; seam=the mocked services above; no_claim=that the list is the House's own
  it('shows the whole list of both weeks after "Show all"', async () => {
    const schedule = published(Array.from({ length: 78 }, (_, i) => item(i + 1)))
    schedule.weeks[1] = { ...schedule.weeks[1], status: 'published', items: [item(79, { id: '2026-09-21:79', week: '2026-09-21' })] }
    schedule.weeks[0].items[20].steps = [{ step: 'passed', how: 'by voice vote', date: '2026-09-15' }]
    services.getFloorSchedule.mockResolvedValue(schedule)
    services.getRecentFloorVotes.mockResolvedValue(VOTES)
    const { container } = renderIt({ limit: 20 })
    const button = await screen.findByRole('button', { name: 'Show all 79' })
    const rows = () => container.querySelectorAll('.twof-row--scheduled')
    expect(rows()).toHaveLength(20)
    fireEvent.click(button)
    expect(rows()).toHaveLength(79)
    // The button is gone, so the next Tab must reach the first new bill.
    expect(rows()[20]).toHaveFocus()
    expect(rows()[20]).toHaveTextContent('Passed by voice vote, September 15')
    expect(screen.getByText('H.R. 21').closest('a')).toHaveAttribute('href', '/bill/119/hr/21')
    expect(screen.getByText(/^Next week/)).toHaveTextContent('Next week · week of Sep 21')
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
  })

  it('moves the focus to next week when the first new bill is there', async () => {
    const schedule = published([item(1)])
    schedule.weeks[1] = { ...schedule.weeks[1], status: 'published', items: [item(2, { id: '2026-09-21:2', week: '2026-09-21' })] }
    services.getFloorSchedule.mockResolvedValue(schedule)
    services.getRecentFloorVotes.mockResolvedValue(VOTES)
    const { container } = renderIt({ limit: 1 })
    fireEvent.click(await screen.findByRole('button', { name: 'Show all 2' }))
    expect(container.querySelectorAll('.twof-row--scheduled')[1]).toHaveFocus()
  })

  it('ends a scheduled bill with the vote, with "no recorded vote yet", or with neither when nobody could check', async () => {
    const vote = (roll, extra) => ({ roll_call_id: `house-119-2-${roll}`, voted_at: '2026-09-15', question: 'On Passage', on_passage: true, tally: { yea: 331, nay: 90 }, result: 'Passed', path: `/vote/119/house/2/${roll}`, ...extra })
    services.getFloorSchedule.mockResolvedValue(published([
      item(1, { vote: vote(382) }),
      item(2, { vote: vote(383, { question: 'On Motion to Recommit', on_passage: false, tally: { yea: 209, nay: 213 }, result: 'Motion rejected' }) }),
      item(3, { vote: vote(384, { tally: null, result: null }) }),
      item(4),
      item(5, { vote: undefined, steps: undefined }),
      item(6, { label: 'Motion', billId: null, billHref: null, tellRepHref: null, vote: undefined, steps: undefined }),
      item(7, { steps: [{ step: 'passed', how: 'by voice vote', date: '2026-09-15' }, { step: 'with_president', how: null, date: '2026-09-16' }] }),
      item(8, { vote: vote(385, { question: 'On Motion to Recommit', on_passage: false, tally: null, result: 'Motion rejected' }), steps: [{ step: 'failed', how: 'by voice vote', date: '2026-09-15' }] }),
      item(9, { steps: null }),
    ]))
    services.getRecentFloorVotes.mockResolvedValue(null)
    const { container } = renderIt({ limit: 9 })
    await screen.findByText('H.R. 1')
    const feet = [...container.querySelectorAll('.twof-row--scheduled .twof-row-foot')]
    expect(feet.map((f) => [...f.querySelectorAll('a, span:not(.twof-srcs)')].map((c) => c.textContent))).toEqual([
      ['Passed', '331 yes, 90 no', 'House Roll 382', 'Tell your rep what you think', 'Congress.gov', 'docs.house.gov'],
      ['On Motion to Recommit', 'Motion rejected', '209 yes, 213 no', 'House Roll 383', 'Tell your rep before the vote', 'Congress.gov', 'docs.house.gov'],
      ['Voted on Sep 15', 'House Roll 384', 'Tell your rep what you think', 'Congress.gov', 'docs.house.gov'],
      ['No recorded vote yet', 'Tell your rep before the vote', 'Congress.gov', 'docs.house.gov'],
      ['Tell your rep what you think', 'Congress.gov', 'docs.house.gov'],
      ['docs.house.gov'],
      ['Passed by voice vote, September 15', 'With the President since September 16', 'Tell your rep what you think', 'Congress.gov', 'docs.house.gov'],
      ['On Motion to Recommit', 'Motion rejected', 'House Roll 385', 'Failed by voice vote, September 15', 'Tell your rep what you think', 'Congress.gov', 'docs.house.gov'],
      ['We couldn’t check Congress.gov right now', 'Tell your rep what you think', 'Congress.gov', 'docs.house.gov'],
    ])
    expect(screen.getByText('Passed by voice vote, September 15')).toHaveClass('twof-result--pass')
    expect(screen.getByText('House Roll 382')).toHaveAttribute('href', '/vote/119/house/2/382')
    expect(screen.getByText('Passed')).toHaveClass('twof-result--pass')
    expect(screen.getAllByText('Congress.gov')[3]).toHaveAttribute('href', 'https://www.congress.gov/bill/119th-congress/house-bill/4')
    expect(screen.getByText('We couldn’t check for votes on these bills right now.')).toBeInTheDocument()
    expect(screen.getByText(/Many bills pass by voice, with no recorded vote\./)).toBeInTheDocument()
  })

  it('does not say it could not check when only items without a bill have no vote', async () => {
    services.getFloorSchedule.mockResolvedValue(published([item(1), item(2, { label: 'Motion', billId: null, billHref: null, tellRepHref: null, vote: undefined })]))
    services.getRecentFloorVotes.mockResolvedValue(null)
    renderIt()
    await screen.findByText('Motion')
    expect(screen.queryByText(/couldn’t check/)).toBeNull()
  })

  it('omits the Recorded column and its query when showRecorded is false', async () => {
    services.getFloorSchedule.mockResolvedValue(published([item(7)]))
    renderIt({ showRecorded: false })
    await screen.findByText('H.R. 7')
    expect(screen.queryByText('Recorded')).toBeNull()
    expect(services.getRecentFloorVotes).not.toHaveBeenCalled()
  })

  it('shows a non-bill item without a bill or tell-your-rep link', async () => {
    services.getFloorSchedule.mockResolvedValue(published([item(9, { label: 'Motion', billHref: null, tellRepHref: null })]))
    services.getRecentFloorVotes.mockResolvedValue(VOTES)
    renderIt()
    await screen.findByText('Motion')
    expect(screen.getByText('Motion').closest('a')).toBeNull()
    await waitFor(() => expect(screen.queryByText(/Tell your rep/)).toBeNull())
  })

  it('formats week labels without a timezone shift', () => {
    expect(weekLabel('2026-09-14')).toBe('Sep 14')
    expect(weekLabel('2026-01-05')).toBe('Jan 5')
  })
})

describe('ThisWeekPage', () => {
  afterEach(cleanup)

  it('uses the info-page hero and is no longer a server-rendered static page', () => {
    services.getFloorSchedule.mockReturnValue(pending())
    services.getRecentFloorVotes.mockReturnValue(pending())
    const { container } = render(
      <HelmetProvider><MemoryRouter><ThisWeekPage /></MemoryRouter></HelmetProvider>
    )
    const hero = container.querySelector('.info-page.ip-wide .ip-hero')
    expect(hero).not.toBeNull()
    // No label above the headline (house rules, 2026-11-14).
    expect(hero.querySelector('.ip-kicker')).toBeNull()
    expect(hero.querySelector('.ip-updated').textContent).toBe('119th Congress · updated daily')
    const h1s = container.querySelectorAll('h1')
    expect(h1s).toHaveLength(1)
    expect(h1s[0].classList.contains('ip-title')).toBe(true)
    expect(h1s[0].textContent).toBe('This Week On The Floor')
    // Public, rendered by the app only: no server-rendered copy to keep in step.
    expect(STATIC_PAGES['/this-week']).toBeUndefined()
    // The floor component sits outside .info-page so its row type is its own.
    expect(container.querySelector('.info-page .twof')).toBeNull()
    expect(container.querySelector('.twof-page-body .twof')).not.toBeNull()
    // The page has its own title, so the component's H2 is off,
    // and the page root is not a second <main>.
    expect(container.querySelector('.twof-kicker, .twof-heading')).toBeNull()
    expect(container.querySelector('main')).toBeNull()
    expect(container.querySelector('.twof-page-body .twof').getAttribute('aria-label')).toBe('This week on the floor')
  })

  // Extended by /ship test coverage audit (2026-11-17).
  // Value: protects=/this-week is public again, so the page sets its canonical
  //   URL and carries no robots noindex tag;
  //   fails_when=the noindex prop comes back on the page's SEO, keeping a
  //   public page out of search results;
  //   why_new=the test above checks layout only; noindex is asserted for /auth
  //   alone (Auth.test.jsx);
  //   seam=none;
  //   no_claim=that search engines index the page, or that the sitemap lists it
  it('is indexable now that it is public', async () => {
    services.getFloorSchedule.mockReturnValue(pending())
    services.getRecentFloorVotes.mockReturnValue(pending())
    render(<HelmetProvider><MemoryRouter><ThisWeekPage /></MemoryRouter></HelmetProvider>)
    await waitFor(() => expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toMatch(/\/this-week$/))
    expect(document.querySelector('meta[name="robots"]')).toBeNull()
  })
})

// Value: protects=the Speaker's election on This Week; fails_when=the row has no count or prints yes and no; why_new=votes by name are new; seam=the mocked services above
describe('ThisWeekOnFloor and the election of the Speaker', () => {
  afterEach(cleanup)
  it('shows the count per person and who was elected', async () => {
    services.getFloorSchedule.mockResolvedValue(published([]))
    services.getRecentFloorVotes.mockResolvedValue({ recordedThrough: '2027-01-03', votes: [
      { id: 'house-120-1-2', chamber: 'House', number: 2, question: 'Election of the Speaker', description: null, bill: null, yea: null, nay: null, result: 'Johnson (LA) elected', candidates: [{ candidate: 'Johnson (LA)', votes: 218 }, { candidate: 'Jeffries', votes: 215 }] },
      { id: 'house-120-1-1', chamber: 'House', number: 1, question: 'Election of the Speaker', description: null, bill: null, yea: null, nay: null, result: 'No one elected', candidates: [{ candidate: 'Jeffries', votes: 1 }] },
    ] })
    const { container } = renderIt()
    expect(await screen.findByText('Johnson (LA) 218, Jeffries 215')).toBeInTheDocument()
    expect([...container.querySelectorAll('.twof-result')].map((n) => [n.textContent, n.className])).toEqual([
      ['Johnson (LA) elected', 'twof-result twof-result--pass'], ['No one elected', 'twof-result twof-result--fail'],
    ])
  })
})
