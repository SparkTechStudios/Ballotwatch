import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const { services } = vi.hoisted(() => ({
  services: {
    getRecentFloorVotes: vi.fn(),
    getMemberRecord: vi.fn(),
  },
}))

vi.mock('../../src/services/floorVotes', async (importOriginal) => ({ ...(await importOriginal()), getRecentFloorVotes: services.getRecentFloorVotes }))
vi.mock('../../src/services/memberRecord', () => ({ getMemberRecord: services.getMemberRecord }))
vi.mock('../../src/services/congress', () => ({
  getRecentBills: vi.fn().mockResolvedValue([]),
  getTrendingBills: vi.fn().mockResolvedValue([]),
}))
vi.mock('../../src/services/userService', () => ({ saveUserAddress: vi.fn() }))

import Landing from '../../src/components/Landing'

const record = {
  id: 'B001318', name: 'Becca Balint', chamber: 'house', state: 'VT',
  stats: { total: 10, cast: 9, notVoting: 1 },
  recentVotes: [
    { roll_call_id: 'house-119-2-281', chamber: 'House', roll: 281, question: 'On Passage', bill: { label: 'H.R. 8800', title: 'Clean Water Act of 2026' }, path: '/vote/119/house/2/281', position: 'Yea' },
    { roll_call_id: 'house-119-2-280', chamber: 'House', roll: 280, question: 'On Motion to Recommit', bill: null, path: '/vote/119/house/2/280', position: 'Nay' },
  ],
}

function renderLanding() {
  return render(<HelmetProvider><MemoryRouter><Landing /></MemoryRouter></HelmetProvider>)
}

beforeEach(() => {
  Object.values(services).forEach((m) => m.mockReset())
  services.getMemberRecord.mockResolvedValue(null)
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
})
afterEach(cleanup)

describe('Landing: a member record and a message, from live data', () => {
  it('shows a real member’s latest votes on bills, in plain words, linked to the record', async () => {
    services.getMemberRecord.mockResolvedValue(record)
    const { container } = renderLanding()
    await waitFor(() => expect(container.querySelector('.phone-votes a')).not.toBeNull())
    const rows = [...container.querySelectorAll('.phone-votes li')]
    // A vote with no bill title says nothing to a reader, so it is left out.
    expect(rows).toHaveLength(1)
    expect(rows[0].querySelector('a').textContent).toBe('Clean Water Act of 2026')
    expect(rows[0].querySelector('a').getAttribute('href')).toBe('/vote/119/house/2/281')
    expect(rows[0].querySelector('strong').textContent).toBe('Yes')
    expect(container.querySelector('.phone-end a').getAttribute('href')).toBe('/politician/H001061-john-hoeven')
    expect(container.querySelector('.record-pick a').getAttribute('href')).toBe('/members')
  })

  it('reads another member when the reader picks one', async () => {
    services.getMemberRecord.mockResolvedValue(record)
    const { container } = renderLanding()
    await waitFor(() => expect(services.getMemberRecord).toHaveBeenCalledWith('H001061'))
    const cramer = [...container.querySelectorAll('.record-person')].find((b) => b.textContent.includes('Kevin Cramer'))
    fireEvent.click(cramer)
    await waitFor(() => expect(services.getMemberRecord).toHaveBeenCalledWith('C001096'))
    expect(cramer.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.phone-name').textContent).toBe('Kevin Cramer')
  })

  it('says so when the record cannot be read, and never invents votes', async () => {
    services.getMemberRecord.mockRejectedValue(new Error('offline'))
    const { container } = renderLanding()
    await waitFor(() => expect(container.querySelector('.phone-empty')).toBeTruthy())
    expect(container.querySelector('.phone-votes')).toBeNull()
  })

  it('starts the letter with the senator’s own vote and keeps what the reader typed', () => {
    const { container } = renderLanding()
    const box = container.querySelector('.letter textarea')
    expect(box.value).toContain('Dear Senator Coons,')
    expect(box.value).toContain('On December 20, 2026 you voted yes on the Protect College Sports Act of 2026 (S. 4668)')
    fireEvent.change(box, { target: { value: box.value.replace('[your reason]', 'my daughter swims for Delaware') } })
    fireEvent.click(container.querySelector('input[value="disagree"]'))
    fireEvent.change(container.querySelector('.letter select'), { target: { value: 'H001061' } })
    expect(box.value).toContain('Dear Senator Hoeven,')
    expect(box.value).toContain('you voted no on')
    expect(box.value).toContain('I disagree with your vote because my daughter swims for Delaware.')
  })

  it('copies the message and opens the senator’s own page; it sends nothing', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const { container } = renderLanding()
    fireEvent.submit(container.querySelector('.letter form'))
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://www.coons.senate.gov/contact', '_blank', 'noopener'))
    expect(writeText.mock.calls[0][0]).toContain('Dear Senator Coons,')
    open.mockRestore()
  })
})
