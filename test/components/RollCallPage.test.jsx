import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const { services } = vi.hoisted(() => ({ services: { getRollCall: vi.fn() } }))
// Keep the real fromPrerender: the page hydrates from the server-rendered record through it.
vi.mock('../../src/services/rollCall', async (importOriginal) => ({ ...(await importOriginal()), getRollCall: services.getRollCall }))

import RollCallPage from '../../src/components/RollCallPage'

const rollCall = {
  id: 'house-119-2-295', chamberKey: 'house', chamber: 'House', congress: 119, session: 2, number: 295,
  question: 'On Passage', description: null, votedAt: '2026-09-03',
  bill: { id: '119-hr-4795', label: 'H.R. 4795', href: '/bill/119/hr/4795', title: 'Water Resources Development Act of 2026', source_url: 'https://www.congress.gov/bill/119th-congress/house-bill/4795' },
  tally: { yea: 380, nay: 40, present: 0, notVoting: 15 },
  party: { dem: { yea: 200, nay: 10 }, rep: { yea: 180, nay: 30 }, ind: { yea: 0, nay: 0 } },
  result: 'Passed',
  sourceUrl: 'https://clerk.house.gov/Votes/2026295',
  votes: [
    { position: 'Not Voting', member: { id: 'B001314', name: 'Aaron Bean', party: 'Republican', state: 'FL', district: '4' } },
    { position: 'Nay', member: { id: 'P000197', name: 'Nancy Pelosi', party: 'Democratic', state: 'CA', district: '11' } },
    { position: 'Yea', member: { id: 'A000055', name: 'Robert Aderholt', party: 'Republican', state: 'AL', district: '4' } },
  ],
}

function renderAt(path) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/vote/:congress/:chamber/:session/:roll" element={<RollCallPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  )
}

const rowNames = (container) => [...container.querySelectorAll('.rc-list li a')].map((a) => a.textContent)

beforeEach(() => services.getRollCall.mockReset())
afterEach(cleanup)

// This one test walks many renders; under load it has exceeded the 5 s default.
describe('RollCallPage', { timeout: 30000 }, () => {
  it('says who broke a Senate tie, or links the official record when we do not know', async () => {
    const senate = { ...rollCall, id: 'senate-119-1-15', chamberKey: 'senate', chamber: 'Senate', session: 1, number: 15, question: 'On the Nomination', bill: null, votes: [], tally: { yea: 50, nay: 50, present: 0, notVoting: 0 }, result: 'Confirmed', resultOfficial: true }
    services.getRollCall.mockResolvedValue(senate)
    const { container, unmount } = renderAt('/vote/119/senate/1/15')
    expect((await screen.findByText('The Vice President broke the tie.')).className).toBe('rc-tie')
    expect(container.querySelector('.rc-result').className).toBe('rc-result rc-result-passed')
    expect(container.querySelector('.rc-colophon').textContent).toContain('The result is the one in the Senate’s official record.')
    unmount()

    const sourceUrl = 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_04999.htm'
    services.getRollCall.mockResolvedValue({ ...senate, id: 'senate-119-2-4999', session: 2, number: 4999, result: 'Tied', sourceUrl })
    const open = renderAt('/vote/119/senate/2/4999').container
    expect((await screen.findByRole('link', { name: 'The official record says whether the Vice President broke the tie.' })).getAttribute('href')).toBe(sourceUrl)
    expect(open.querySelector('.rc-result').className.trim()).toBe('rc-result rc-result-')
  })

  it('finds the members of a state or a territory, with or without its dots', async () => {
    const plaskett = { position: 'Present', member: { id: 'P000610', name: 'Stacey Plaskett', party: 'Democratic', state: 'VI', district: '0' } }
    services.getRollCall.mockResolvedValue({ ...rollCall, votes: [...rollCall.votes, plaskett] })
    const { container } = renderAt('/vote/119/house/2/295')
    const search = await screen.findByRole('searchbox', { name: 'Filter members by name or state' })
    for (const typed of ['U.S. Virgin Islands', 'us virgin', 'VI', 'Plaskett']) {
      fireEvent.change(search, { target: { value: typed } })
      expect(rowNames(container)).toEqual(['Stacey Plaskett'])
    }
    fireEvent.change(search, { target: { value: 'cal' } })
    expect(rowNames(container)).toEqual(['Nancy Pelosi'])
  })

  it('renders the record, filters members by name, state, and position, and handles missing roll calls', async () => {
    services.getRollCall.mockResolvedValue(rollCall)
    const { container } = renderAt('/vote/119/house/2/295')

    expect(screen.getByText('Loading the roll call…')).toBeTruthy()
    await screen.findByRole('heading', { level: 1 })
    expect(services.getRollCall).toHaveBeenCalledWith({ congress: '119', chamber: 'house', session: '2', roll: '295' })

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Water Resources Development Act of 2026')
    // The question Congress was asked stays right under the bill's name.
    expect(container.querySelector('.rc-standfirst').textContent).toBe('On Passage on H.R. 4795')
    expect(screen.getByRole('link', { name: 'H.R. 4795' }).getAttribute('href')).toBe('/bill/119/hr/4795')
    expect([...container.querySelectorAll('.crowd-count')].map((n) => n.textContent)).toEqual(['380 Yes', '40 No'])
    expect(container.querySelector('.rc-result').className).toContain('rc-result-passed')
    expect([...container.querySelectorAll('.crowd-who')].map((n) => n.textContent)).toEqual(['200 Democrats, 180 Republicans', '30 Republicans, 10 Democrats'])
    expect(screen.getByRole('link', { name: 'Official record' }).getAttribute('href')).toBe('https://clerk.house.gov/Votes/2026295')
    expect(screen.getByRole('link', { name: 'Nancy Pelosi' }).getAttribute('href')).toBe('/politician/P000197-nancy-pelosi')
    expect(rowNames(container)).toEqual(['Aaron Bean', 'Nancy Pelosi', 'Robert Aderholt'])
    expect(container.querySelector('.rc-position-not-voting').textContent).toBe('Not voting')
    // The "Tell your rep" hand-off sits on the page, closed until asked for.
    expect(container.querySelector('#tell-your-rep')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Write to your representative about this' }).getAttribute('aria-expanded')).toBe('false')

    const search = screen.getByRole('searchbox', { name: 'Filter members by name or state' })
    for (const typed of ['  PEL ', 'Pélosi']) {
      fireEvent.change(search, { target: { value: typed } })
      expect(rowNames(container)).toEqual(['Nancy Pelosi'])
    }

    fireEvent.change(search, { target: { value: 'al' } })          // a state code matches exactly, not as a substring
    expect(rowNames(container)).toEqual(['Robert Aderholt'])

    fireEvent.change(search, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    expect(rowNames(container)).toEqual(['Robert Aderholt'])
    expect(screen.getByRole('button', { name: 'Yes' }).className).toBe('btn-toggle is-active')

    fireEvent.click(screen.getByRole('button', { name: 'Not voting' }))
    expect(rowNames(container)).toEqual(['Aaron Bean'])

    fireEvent.click(screen.getByRole('button', { name: 'Present' }))
    expect(rowNames(container)).toEqual([])
    expect(screen.getByText('No members match that filter.')).toBeTruthy()

    // Name and position filters combine.
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    fireEvent.change(search, { target: { value: 'aderholt' } })
    expect(rowNames(container)).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(rowNames(container)).toEqual(['Robert Aderholt'])

    // Unknown roll call: the not-found page, never a crash.
    cleanup()
    services.getRollCall.mockResolvedValue(null)
    renderAt('/vote/119/senate/1/9999')
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Roll Call Not Found')
    expect(screen.getByText(/senate roll call 9999 for session 1 of the 119th Congress/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Browse bills' }).getAttribute('href')).toBe('/bills')

    cleanup()
    services.getRollCall.mockRejectedValue(new Error('network'))
    renderAt('/vote/119/house/2/1')
    // A failed read is no missing vote. The official record is still there to open.
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Vote Temporarily Unavailable')
    expect(screen.getByText(/House roll call 1 could not be read just now/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'official record' }).getAttribute('href')).toBe('https://clerk.house.gov/Votes/20261')
    expect(screen.queryByText(/We don't hold/)).toBeNull()

    // A server-rendered page embeds its record: when it matches the route there is no fetch and no spinner.
    cleanup()
    services.getRollCall.mockReset()
    const script = document.createElement('script')
    script.id = '__bw_page'
    script.type = 'application/json'
    script.textContent = JSON.stringify({ kind: 'vote', id: 'house-119-2-295', question: 'On Passage', description: null, voted_at: '2026-09-03', bill: { id: '119-hr-4795', title: 'Water Resources Development Act of 2026', source_url: null }, tally: { yea: 380, nay: 40, present: 0, notVoting: 15 }, party: null, result: 'Passed', source_url: 'https://clerk.house.gov/Votes/2026295', votes: [{ position: 'Yea', member: { id: 'A000055', name: 'Robert Aderholt', party: 'Republican', state: 'AL', district: '4' } }] })
    document.body.appendChild(script)
    try {
      const { container: embedded } = renderAt('/vote/119/house/2/295')
      expect(screen.queryByText('Loading the roll call…')).toBeNull()
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Water Resources Development Act of 2026')
      expect(rowNames(embedded)).toEqual(['Robert Aderholt'])
      expect(services.getRollCall).not.toHaveBeenCalled()

      // A different roll call ignores the embedded record and fetches its own.
      cleanup()
      services.getRollCall.mockResolvedValue(rollCall)
      renderAt('/vote/119/house/2/296')
      expect(screen.getByText('Loading the roll call…')).toBeTruthy()
      await screen.findByRole('heading', { level: 1 })
      expect(services.getRollCall).toHaveBeenCalledWith({ congress: '119', chamber: 'house', session: '2', roll: '296' })
    } finally {
      script.remove()
    }

    // A roll call with no tally and no member rows says so instead of inventing numbers.
    cleanup()
    services.getRollCall.mockResolvedValue({ ...rollCall, tally: null, party: null, result: null, bill: null, description: 'Motion to adjourn', votes: [], sourceUrl: null })
    const { container: bare } = renderAt('/vote/119/house/2/294')
    await screen.findByRole('heading', { level: 1 })
    expect(screen.getByText('Tally not yet recorded.')).toBeTruthy()
    expect(screen.getByText('Member-level votes for this roll call have not been ingested yet.')).toBeTruthy()
    expect(bare.querySelector('.rc-standfirst').textContent).toBe('Motion to adjourn')
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(screen.queryByRole('link', { name: /Official record/ })).toBeNull()
  })

  it('draws the Senate as a crowd only when the members on file add up to the official count', async () => {
    const senate = { ...rollCall, chamberKey: 'senate', chamber: 'Senate', tally: { yea: 60, nay: 40, present: 0, notVoting: 0 }, party: { dem: { yea: 60, nay: 0 }, rep: { yea: 0, nay: 40 }, ind: { yea: 0, nay: 0 } } }
    services.getRollCall.mockResolvedValue({ ...senate, votes: rollCall.votes.slice(1) })
    const { container, unmount } = renderAt('/vote/119/senate/2/1')
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelector('.crowd')).toBeNull()
    expect([...container.querySelectorAll('.crowd-count')].map((n) => n.textContent)).toEqual(['60 Yes', '40 No'])
    unmount()

    services.getRollCall.mockResolvedValue({ ...senate, tally: { yea: 1, nay: 1, present: 0, notVoting: 1 }, votes: rollCall.votes })
    const full = renderAt('/vote/119/senate/2/1').container
    await screen.findByRole('heading', { level: 1 })
    expect(full.querySelectorAll('.crowd .crowd-face')).toHaveLength(3)
  })

  it('says what a bill without a title is about, from the roll call', async () => {
    services.getRollCall.mockResolvedValue({ ...rollCall, bill: { ...rollCall.bill, title: null }, description: 'Water projects for ports and rivers' })
    const { container } = renderAt('/vote/119/house/2/295')
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelector('.rc-standfirst').textContent).toBe('On H.R. 4795: Water projects for ports and rivers')
  })

  it('prints every member, not the first look', async () => {
    const votes = Array.from({ length: 30 }, (_, i) => ({ position: 'Yea', member: { id: `A0000${String(i).padStart(2, '0')}`, name: `Member ${i}`, party: 'Republican', state: 'AL', district: '1' } }))
    services.getRollCall.mockResolvedValue({ ...rollCall, votes })
    const { container } = renderAt('/vote/119/house/2/295')
    await screen.findByRole('heading', { level: 1 })
    expect(container.querySelectorAll('.rc-list li')).toHaveLength(24)
    act(() => { window.dispatchEvent(new Event('beforeprint')) })
    expect(container.querySelectorAll('.rc-list li')).toHaveLength(30)
  })
})
