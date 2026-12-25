import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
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
  id: 'H001061', name: 'John Hoeven', chamber: 'senate', state: 'ND',
  stats: { total: 10, cast: 9, notVoting: 1 },
  recentVotes: [
    { roll_call_id: 'senate-119-2-281', chamber: 'Senate', roll: 281, question: 'On Passage', bill: { label: 'H.R. 8800', title: 'Clean Water Act of 2026' }, path: '/vote/119/senate/2/281', position: 'Yea' },
    { roll_call_id: 'senate-119-2-280', chamber: 'Senate', roll: 280, question: 'On Motion to Recommit', bill: null, path: '/vote/119/senate/2/280', position: 'Nay' },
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
    expect(rows[0].querySelector('a').getAttribute('href')).toBe('/vote/119/senate/2/281')
    expect(rows[0].querySelector('strong').textContent).toBe('Yes')
    expect(container.querySelector('.phone-end a').getAttribute('href')).toBe('/politician/H001061-john-hoeven')
    expect(container.querySelector('.record-pick a').getAttribute('href')).toBe('/members')
    expect(container.querySelector('.record-links a[href$="/record"]').getAttribute('href')).toBe('/politician/H001061-john-hoeven/record')
    expect(container.querySelector('a[href$="#tell-your-rep"]').getAttribute('href')).toBe('/vote/119/senate/2/281#tell-your-rep')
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

  it('does not call a record without bill votes an error', async () => {
    services.getMemberRecord.mockResolvedValue({ ...record, recentVotes: [record.recentVotes[1]] })
    const { container } = renderLanding()
    await waitFor(() => expect(container.querySelector('.phone-empty')).toBeTruthy())
    expect(container.querySelector('.phone-empty').textContent).toBe('No recent votes on a named bill.')
    // The latest vote can still be written about, whatever it was on.
    expect(container.querySelector('a[href$="#tell-your-rep"]').getAttribute('href')).toBe('/vote/119/senate/2/280#tell-your-rep')
  })

  it('orders votes of the same day by roll call, and writes about the newest', async () => {
    const vote = (roll, title) => ({ roll_call_id: `senate-119-2-${roll}`, chamber: 'Senate', roll, voted_at: '2026-12-20', question: 'On the Motion', bill: title ? { label: `S. ${roll}`, title } : null, path: `/vote/119/senate/2/${roll}`, position: 'Yea' })
    services.getMemberRecord.mockResolvedValue({ ...record, recentVotes: [vote(332, 'Older Act'), vote(341, null), vote(333, 'Newer Act')] })
    const { container } = renderLanding()
    await waitFor(() => expect(container.querySelector('.phone-votes a')).not.toBeNull())
    expect([...container.querySelectorAll('.phone-votes a')].map((a) => a.textContent)).toEqual(['Newer Act', 'Older Act'])
    expect(container.querySelector('a[href$="#tell-your-rep"]').getAttribute('href')).toBe('/vote/119/senate/2/341#tell-your-rep')
    expect(container.querySelector('.phone-stats').textContent).toBe('Voted on 9 of 10 roll calls, missed 1')
  })

  it('never carries a rewritten sentence about one senator’s vote to another', () => {
    const { container } = renderLanding()
    const box = container.querySelector('.letter textarea')
    const select = container.querySelector('.letter select')
    fireEvent.change(box, { target: { value: box.value.replace('you voted yes on', 'you voted YES on') } })
    fireEvent.change(select, { target: { value: 'H001061' } })
    expect(box.value).toContain('you voted no on')
    expect(box.value).not.toContain('YES')
    expect(container.querySelector('.letter-send [role="status"]').textContent).toContain('choose Christopher Coons again')
    fireEvent.change(select, { target: { value: 'C001088' } })
    expect(box.value).toContain('Dear Senator Coons,')
    expect(box.value).toContain('you voted YES on')
  })

  it('keeps every senator’s own message, and never moves an amended sentence', () => {
    const { container } = renderLanding()
    const box = container.querySelector('.letter textarea')
    const pick = (id) => fireEvent.change(container.querySelector('.letter select'), { target: { value: id } })
    fireEvent.change(box, { target: { value: box.value.replace('you voted yes on', 'you voted yes on the Delaware amendment to') } })
    pick('H001061')
    expect(box.value).not.toContain('Delaware')
    fireEvent.change(box, { target: { value: box.value.replace('[your reason]', 'my son plays for Minot') } })
    pick('C001088')
    expect(box.value).toContain('the Delaware amendment to')
    pick('H001061')
    expect(box.value).toContain('Dear Senator Hoeven,')
    expect(box.value).toContain('my son plays for Minot')
  })

  it('forgets a rewritten message once the reader has put the original back', () => {
    const { container } = renderLanding()
    const box = container.querySelector('.letter textarea')
    const original = box.value
    const pick = (id) => fireEvent.change(container.querySelector('.letter select'), { target: { value: id } })
    fireEvent.change(box, { target: { value: 'personal' } })
    pick('H001061'); pick('C001088')
    expect(box.value).toBe('personal')
    fireEvent.change(box, { target: { value: original } })
    pick('H001061'); pick('C001088')
    expect(box.value).toBe(original)
  })

  it('does not bring a discarded reason back from the letter that borrowed it', () => {
    const { container } = renderLanding()
    const box = container.querySelector('.letter textarea')
    const original = box.value
    const pick = (id) => fireEvent.change(container.querySelector('.letter select'), { target: { value: id } })
    fireEvent.change(box, { target: { value: original.replace('[your reason]', 'my first reason') } })
    pick('H001061')
    expect(box.value).toContain('my first reason')
    pick('C001088')
    fireEvent.change(box, { target: { value: original } })
    pick('H001061'); pick('C001088')
    expect(box.value).toBe(original)
  })

  it('does not bring back a borrowed reason the reader took out before leaving that letter', () => {
    const { container } = renderLanding()
    const box = container.querySelector('.letter textarea')
    const pick = (id) => fireEvent.change(container.querySelector('.letter select'), { target: { value: id } })
    fireEvent.change(box, { target: { value: box.value.replace('[your reason]', 'my own reason') } })
    pick('H001061')
    const restored = box.value.replace('my own reason', '[your reason]')
    fireEvent.change(box, { target: { value: restored } })
    pick('C001088')
    expect(box.value).toContain('my own reason')
    pick('H001061')
    expect(box.value).toBe(restored)
  })

  it('keeps an edited message to a senator who leaves while the page is open', () => {
    vi.useFakeTimers({ now: Date.parse('2027-01-03T16:58:00Z') })
    try {
      const { container } = renderLanding()
      const box = container.querySelector('.letter textarea')
      const pick = (id) => fireEvent.change(container.querySelector('.letter select'), { target: { value: id } })
      pick('M000355')
      fireEvent.change(box, { target: { value: 'My own words to the senator' } })
      act(() => { vi.advanceTimersByTime(3 * 60 * 1000) })
      expect(box.value).toBe('My own words to the senator')
      expect(container.querySelector('.letter-send [role="status"]').textContent).toContain('has left the Senate')
      pick('C001088')
      expect(box.value).toContain('Dear Senator Coons,')
      pick('M000355')
      expect(box.value).toBe('My own words to the senator')
    } finally { vi.useRealTimers() }
  })

  it('drops departed senators and changes tense when the new Congress begins on an open page', () => {
    vi.useFakeTimers({ now: Date.parse('2027-01-03T16:58:00Z') })
    try {
      const { container } = renderLanding()
      const options = () => container.querySelectorAll('.letter select option').length
      fireEvent.change(container.querySelector('.letter select'), { target: { value: 'M000355' } })
      expect(options()).toBe(100)
      expect(container.querySelector('.home-incoming').textContent).toContain('begins January 3')
      act(() => { vi.advanceTimersByTime(3 * 60 * 1000) })
      expect(options()).toBeLessThan(100)
      expect(container.querySelector('.home-incoming').textContent).toContain('began January 3')
      expect(container.querySelector('.letter textarea').value).not.toContain('McConnell')
      expect(container.querySelector('.letter-send [role="status"]').textContent).toContain('has left the Senate')
    } finally { vi.useRealTimers() }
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
    window.va = vi.fn()
    const events = () => window.va.mock.calls.filter(([type]) => type === 'event').map(([, e]) => [e.name, e.data])
    const box = container.querySelector('.letter textarea')
    fireEvent.change(box, { target: { value: box.value + ' One.' } })
    fireEvent.change(box, { target: { value: box.value + ' Two.' } })
    fireEvent.submit(container.querySelector('.letter form'))
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://www.coons.senate.gov/contact', '_blank', 'noopener'))
    expect(writeText.mock.calls[0][0]).toContain('Dear Senator Coons,')
    // Counted under the same names as a message from a vote page, without the text.
    const about = { ref: 'vote:119-senate-2-333', member: 'C001088' }
    expect(events()).toEqual([['draft_opened', about], ['contact_page_opened', about]])
    delete window.va
    open.mockRestore()
  })
})
