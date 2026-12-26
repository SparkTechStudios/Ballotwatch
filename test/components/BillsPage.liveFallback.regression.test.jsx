import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

// Regression: /bills showed "Failed to load bills: Request failed with status
// code 504" when Congress.gov timed out behind /api/proxy/congress/bill/119
// (production, 2026-10-05 15:20-15:33 UTC). The current-Congress list now
// falls back to the database copy the ETL keeps.

const services = vi.hoisted(() => ({
  searchBills: vi.fn(),
  getTrendingBills: vi.fn(),
  searchBillsInDb: vi.fn(),
  getLatestBillCongress: vi.fn(),
}))

vi.mock('../../src/services/congress', () => ({
  searchBills: services.searchBills,
  getTrendingBills: services.getTrendingBills,
}))
vi.mock('../../src/services/billsDb', () => ({ getLatestBillCongress: services.getLatestBillCongress, searchBillsInDb: services.searchBillsInDb }))

import BillsPage from '../../src/components/BillsPage'

function dbPage(start, count = 20) {
  return Array.from({ length: count }, (_, i) => ({
    id: `119-hr-${start + i}`,
    congress: 119,
    type: 'HR',
    number: start + i,
    title: `Database Bill ${start + i}`,
    introducedDate: '2026-09-30',
    sponsors: [],
  }))
}

function timeout504() {
  return Object.assign(new Error('Request failed with status code 504'), { response: { status: 504 } })
}

function renderPage() {
  return render(
    <HelmetProvider>
      <MemoryRouter>
        <BillsPage />
      </MemoryRouter>
    </HelmetProvider>,
  )
}

beforeEach(() => {
  vi.setSystemTime(new Date('2026-12-06T12:00:00Z'))
  Object.values(services).forEach((mock) => mock.mockReset())
  services.getTrendingBills.mockResolvedValue([])
  services.getLatestBillCongress.mockResolvedValue(119)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('BillsPage when Congress.gov is unavailable', () => {
  it('shows the database copy of the current Congress instead of an error', async () => {
    services.searchBills.mockRejectedValue(timeout504())
    services.searchBillsInDb.mockResolvedValue(dbPage(1))

    renderPage()

    expect(await screen.findByText('Database Bill 1')).toBeInTheDocument()
    expect(screen.queryByText(/Failed to load bills/)).not.toBeInTheDocument()
    expect(services.searchBills).toHaveBeenCalledWith(expect.objectContaining({ congress: 119, offset: 0 }))
    expect(services.searchBillsInDb).toHaveBeenCalledWith(expect.objectContaining({
      congress: 119,
      billType: null,
      limit: 20,
      offset: 0,
    }))
  })

  it('shows how far each bill has got, from the stage stored in the database', async () => {
    const stages = [
      ['enacted', 'Became law'],
      ['passed_both', 'Passed House and Senate'],
      ['passed_one', 'Passed one chamber'],
      ['floor', 'In progress'],
      ['referred', 'In committee'],
      ['introduced', 'Introduced'],
      ['dead', 'Failed or vetoed'],
      ['unknown', 'In progress'],
      [null, 'In progress'],
    ]
    services.searchBills.mockRejectedValue(timeout504())
    services.searchBillsInDb.mockResolvedValue(
      dbPage(1, stages.length).map((bill, i) => ({ ...bill, legislative_stage: stages[i][0] })),
    )

    renderPage()
    await screen.findByText('Database Bill 1')

    const shown = [...document.querySelectorAll('.bill-status')].map((el) => el.textContent)
    expect(shown).toEqual(stages.map(([, label]) => label))
  })

  it('does not take the rule for the debate on a bill for the bill, or its committee', async () => {
    const live = (number, text) => ({ congress: 119, type: 'HR', number, title: `Live Bill ${number}`, latestAction: { text } })
    services.searchBills.mockResolvedValue({ bills: [
      live(4366, 'Rule H. Res. 988 passed House.'), live(26, 'Passed House.'),
      live(9022, 'Rules Committee Resolution H. Res. 1377 Reported to House.'), live(3168, 'Ordered to be Reported by Voice Vote.'),
      // A committee filed its report after the President had signed the bill. Only our database knows that it is a law.
      { ...live(1043, 'By Senator Lee from Committee on Energy and Natural Resources filed written report.'), legislative_stage: 'enacted' },
      { ...live(5498, 'Supplemental report filed by the Committee on Small Business, H. Rept. 119-716, Part II.'), legislative_stage: 'unknown' },
      { ...live(27, 'Passed House.'), legislative_stage: 'referred' },
    ] })
    renderPage()
    await screen.findByText('Live Bill 4366')
    expect([...document.querySelectorAll('.bill-status')].map((el) => el.textContent)).toEqual([
      'In progress', 'Passed House', 'In progress', 'In committee', 'Became law', 'Report filed', 'Passed House',
    ])
  })

  it('keeps paging through the database after falling back', async () => {
    services.searchBills.mockRejectedValue(timeout504())
    services.searchBillsInDb
      .mockResolvedValueOnce(dbPage(1))
      .mockResolvedValueOnce(dbPage(21))

    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Load more bills' }))

    expect(await screen.findByText('Database Bill 21')).toBeInTheDocument()
    expect(services.searchBills).toHaveBeenCalledTimes(1)
    expect(services.searchBillsInDb).toHaveBeenLastCalledWith(expect.objectContaining({ congress: 119, offset: 20 }))
  })

  it('uses the live list and skips the database when Congress.gov answers', async () => {
    services.searchBills.mockResolvedValue({ bills: [{ congress: 119, type: 'HR', number: 5, title: 'Live Bill 5' }] })

    renderPage()

    expect(await screen.findByText('Live Bill 5')).toBeInTheDocument()
    expect(services.searchBillsInDb).not.toHaveBeenCalled()
  })

  it('still reports an error when both sources fail', async () => {
    services.searchBills.mockRejectedValue(timeout504())
    services.searchBillsInDb.mockRejectedValue(new Error('database unavailable'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    renderPage()

    await waitFor(() => expect(screen.getByText(/Failed to load bills: database unavailable/)).toBeInTheDocument())
  })
})

describe('BillsPage at the new Congress boundary', () => {
  it('offers 120 while browsing the available 119 archive', async () => {
    vi.setSystemTime(new Date('2027-01-03T12:00:00Z'))
    services.searchBillsInDb.mockResolvedValue(dbPage(1))
    renderPage()
    expect(await screen.findByText('Database Bill 1')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Congress' })).toHaveValue('119')
    expect(screen.getByRole('option', { name: /120th Congress/ })).toBeInTheDocument()
    expect(services.searchBills).not.toHaveBeenCalled()
  })

  it('starts on 120 once there is data there', async () => {
    vi.setSystemTime(new Date('2027-01-03T12:00:00Z'))
    services.getLatestBillCongress.mockResolvedValue(120)
    services.searchBills.mockResolvedValue({ bills: [{ ...dbPage(1, 1)[0], congress: 120, title: 'New Congress Bill' }] })
    renderPage()
    expect(await screen.findByText('New Congress Bill')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Congress' })).toHaveValue('120')
    expect(screen.getByRole('option', { name: /119th Congress/ })).toBeInTheDocument()
  })
})

// Regression: "Latest action" opened with bills whose last action was a year
// old. The list was sorted, but only the 20 bills whose pages Congress.gov had
// touched last (December 25, 2026).
describe('BillsPage sorted by latest action', () => {
  const live = (from, to, acted) => Array.from({ length: to - from + 1 }, (_, i) => ({
    congress: 119, type: 'HR', number: from + i, title: `Live Bill ${from + i}`,
    latestAction: { actionDate: acted(from + i), text: 'Referred to the Committee on the Judiciary.' },
  }))
  const rows = () => document.querySelector('.bill-list').children
  // By its words: looking 500 rows through for a role takes seconds.
  const more = () => screen.queryByText('Load more bills')

  it('puts the newest action first however deep it stands, shows 20 rows at a time and then reads on', async () => {
    services.searchBills
      .mockResolvedValueOnce({ bills: live(1, 500, (n) => (n === 349 ? '2026-12-24' : n <= 20 ? '2025-06-04' : '2026-11-30')) })
      .mockResolvedValueOnce({ bills: live(501, 501, () => '2026-01-05') })

    renderPage()
    await screen.findByText('Live Bill 349')
    expect(services.searchBills).toHaveBeenCalledWith(expect.objectContaining({ limit: 500, offset: 0 }))
    expect(rows()).toHaveLength(20)
    expect(rows()[0].textContent).toContain('Live Bill 349')
    expect(screen.queryByText('Live Bill 1')).toBeNull()

    for (let shown = 40; shown <= 500; shown += 20) {
      fireEvent.click(more())
      expect(rows()).toHaveLength(shown)
    }
    expect(services.searchBills).toHaveBeenCalledTimes(1)

    fireEvent.click(more())
    await waitFor(() => expect(rows()).toHaveLength(501))
    expect(services.searchBills).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 500, offset: 500 }))
    expect(more()).toBeNull()
  })
})

// Value: protects=the list a reader asked for last, whole and without another list's rows;
//   fails_when=an answer that comes late is added to it, or a database page follows a live one;
//   why_new=the list now loads 500 bills, so answers take longer; seam=the two bill services
describe('BillsPage when answers come late or not at all', () => {
  const live = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => ({ congress: 119, type: 'HR', number: from + i, title: `Live Bill ${from + i}` }))
  const senate = [{ congress: 119, type: 'S', number: 1, title: 'Senate Bill 1' }, { congress: 119, type: 'S', number: 2, title: 'Senate Bill 2' }]
  const titles = () => [...document.querySelectorAll('.bill-title')].map((el) => el.textContent)
  const later = () => { let answer, fail; const promise = new Promise((a, f) => { answer = a; fail = f }); return { promise, answer, fail } }
  const more = () => fireEvent.click(screen.getByText('Load more bills'))
  const showAll = () => { while (titles().length < 500) more() }
  const search = (value) => fireEvent.change(document.querySelector('.bills-desk input[type="search"], .bills-desk input[type="text"]'), { target: { value } })
  const pause = (ms) => act(() => new Promise((r) => setTimeout(r, ms)))

  it('adds nothing of the old list to the new one', async () => {
    const old = later()
    services.searchBills
      .mockResolvedValueOnce({ bills: live(1, 500) })
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ bills: senate })
    renderPage()
    await screen.findByText('Live Bill 1')
    showAll()
    more()
    fireEvent.change(screen.getByRole('combobox', { name: /type/i }), { target: { value: 's' } })
    await screen.findByText('Senate Bill 1')
    await act(async () => old.answer({ bills: live(501, 520) }))
    expect(titles()).toEqual(['Senate Bill 1', 'Senate Bill 2'])
    expect(screen.queryByText('Load more bills')).toBeNull()
  })

  it('adds nothing of the list to a search, shows no unasked rows before the answer, and forgets the search when it is cleared', async () => {
    const old = later()
    services.searchBills.mockResolvedValueOnce({ bills: live(1, 500) }).mockReturnValueOnce(old.promise)
    services.searchBillsInDb.mockResolvedValue(dbPage(7, 1))
    renderPage()
    await screen.findByText('Live Bill 1')
    showAll()
    more()
    search('water')
    await screen.findByText('Database Bill 7')
    await act(async () => old.answer({ bills: live(501, 503) }))
    expect(titles()).toEqual(['Database Bill 7'])

    services.searchBills.mockResolvedValue({ bills: live(1, 500) })
    search('')
    await screen.findByText('Live Bill 1')
    services.searchBillsInDb.mockClear()
    search('wa')
    expect(titles()).toHaveLength(20)
    search('')
    await pause(350)
    expect(services.searchBillsInDb).not.toHaveBeenCalled()
    expect(titles()).toHaveLength(20)
    expect(screen.queryByText(/searching/)).toBeNull()
  })

  it('keeps the live list as it is when the next part does not come, and goes on from there', async () => {
    services.searchBills
      .mockResolvedValueOnce({ bills: live(1, 500) })
      .mockRejectedValueOnce(timeout504())
      .mockResolvedValueOnce({ bills: live(500, 503) })
    renderPage()
    await screen.findByText('Live Bill 1')
    showAll()
    more()
    expect(await screen.findByText('Congress.gov did not answer. Try again in a moment.')).toBeInTheDocument()
    expect(titles()).toHaveLength(500)
    expect(services.searchBillsInDb).not.toHaveBeenCalled()

    more()
    await waitFor(() => expect(titles()).toHaveLength(503))
    expect(services.searchBills).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 500 }))
    expect(new Set(titles()).size).toBe(503) // 500 came twice, because the list had moved
    expect(screen.queryByText(/did not answer/)).toBeNull()
  })

  it('has a bill once that came in two parts of the first 500, with the newest action on top', async () => {
    const acted = (bill, n) => ({ ...bill, latestAction: { actionDate: n === 250 ? '2026-12-24' : '2026-01-01', text: 'x' } })
    services.searchBills.mockResolvedValueOnce({ bills: [...live(1, 250), ...live(250, 499)].map((b) => acted(b, b.number)) }).mockResolvedValueOnce({ bills: [] })
    renderPage()
    await screen.findByText('Live Bill 250')
    expect(titles().filter((t) => t === 'Live Bill 250')).toHaveLength(1)
    expect(document.querySelector('.results-count').textContent).toContain('of 499 loaded')
    // 500 came, so there can be more.
    expect(screen.getByText('Load more bills')).toBeInTheDocument()
  })

  it('searches again after a search that failed, and never calls the bills from before a match', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    services.searchBills.mockResolvedValue({ bills: live(1, 30) })
    services.searchBillsInDb.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce(dbPage(7, 1))
    renderPage()
    await screen.findByText('Live Bill 1')
    search('water')
    const count = () => document.querySelector('.results-count').textContent
    expect(count()).toContain('searching for "water"')
    expect(count()).not.toContain('matching')
    expect(document.querySelector('.bill-list').getAttribute('aria-busy')).toBe('true')

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    await screen.findByText('Database Bill 7')
    expect(services.searchBillsInDb).toHaveBeenCalledTimes(2)
    expect(services.searchBills).toHaveBeenCalledTimes(1)
    expect(titles()).toEqual(['Database Bill 7'])
    expect(count()).toContain('matching "water"')
    expect(document.querySelector('.bill-list').getAttribute('aria-busy')).toBe('false')
  })

  const count = () => document.querySelector('.results-count').textContent

  it('calls nothing a match that was not searched for, and says nothing was found only when an answer is here', async () => {
    services.searchBills.mockResolvedValue({ bills: live(1, 30) })
    const slow = later()
    services.searchBillsInDb.mockResolvedValueOnce([]).mockReturnValueOnce(slow.promise)
    renderPage()
    await screen.findByText('Live Bill 1')
    // One character is not a search.
    search('9')
    await pause(420)
    expect(services.searchBillsInDb).not.toHaveBeenCalled()
    expect(count()).not.toContain('matching')
    expect(count()).toContain('type two or more characters to search')

    search('zzzz')
    expect(await screen.findByText('No bills found matching your criteria')).toBeInTheDocument()
    expect(count()).toContain('matching "zzzz"')
    search('water')
    expect(count()).toContain('searching for "water"')
    expect(screen.queryByText('No bills found matching your criteria')).toBeNull()
    await pause(350)
    expect(screen.queryByText('No bills found matching your criteria')).toBeNull()
    await act(async () => slow.answer(dbPage(7, 1)))
    expect(titles()).toEqual(['Database Bill 7'])
    expect(count()).toContain('matching "water"')
  })

  it('names the order the bills can have: the database copy has no latest action', async () => {
    services.searchBills.mockResolvedValue({ bills: live(1, 30).map((b) => ({ ...b, latestAction: { actionDate: '2026-12-01', text: 'x' } })) })
    services.searchBillsInDb.mockResolvedValue([['2026-03-01', 1], ['2026-09-30', 2], ['2026-05-05', 3]].map(([introducedDate, n]) => ({ ...dbPage(n, 1)[0], introducedDate })))
    renderPage()
    await screen.findByText('Live Bill 1')
    const order = () => screen.getByLabelText('Sort')
    const latest = () => screen.getByRole('option', { name: 'Latest action' })
    expect([order().value, latest().disabled]).toEqual(['latest', false])
    search('water')
    await screen.findByText('Database Bill 2')
    expect([order().value, latest().disabled]).toEqual(['introduced', true])
    expect(titles()).toEqual(['Database Bill 2', 'Database Bill 3', 'Database Bill 1'])
    // What the reader chose comes back with the live list.
    search('')
    await screen.findByText('Live Bill 1')
    expect([order().value, latest().disabled]).toEqual(['latest', false])
  })

  it('keeps a chosen topic in the list, also when no bill has it any more', async () => {
    const about = (bills, name) => bills.map((b) => ({ ...b, policyArea: { name } }))
    services.searchBills.mockResolvedValue({ bills: about(live(1, 30), 'Education') })
    services.searchBillsInDb.mockResolvedValue(about(dbPage(7, 1), 'Water'))
    renderPage()
    await screen.findByText('Live Bill 1')
    fireEvent.click(screen.getByRole('button', { name: /^Education/ }))
    search('water')
    const topic = await screen.findByRole('button', { name: 'Education0' })
    expect(topic).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(topic)
    expect(titles()).toEqual(['Database Bill 7'])
  })

  it('puts the bill whose number was asked for on top, and sorts by cosponsors', async () => {
    services.searchBills.mockResolvedValue({ bills: live(1, 4).map((b, i) => ({ ...b, cosponsors: { count: [3, 0, 342, 12][i] } })) })
    services.searchBillsInDb.mockResolvedValue([{ ...dbPage(9, 1)[0], introducedDate: '2026-12-01' }, { ...dbPage(1, 1)[0], introducedDate: '2025-01-03', exact: true }])
    renderPage()
    await screen.findByText('Live Bill 1')
    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'cosponsors' } })
    expect(titles()).toEqual(['Live Bill 3', 'Live Bill 4', 'Live Bill 1', 'Live Bill 2'])
    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'latest' } })
    search('H.R. 1')
    // Until the answer is here the bills from before cannot be pressed, and nothing calls them bills of this search.
    expect(document.querySelector('.bill-list').hasAttribute('inert')).toBe(true)
    expect(count()).not.toContain('Showing')
    await screen.findByText('Database Bill 9')
    expect(document.querySelector('.bill-list').hasAttribute('inert')).toBe(false)
    expect(titles()).toEqual(['Database Bill 1', 'Database Bill 9'])
  })
})
