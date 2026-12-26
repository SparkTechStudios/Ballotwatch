import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const { getAllCurrentMembers } = vi.hoisted(() => ({ getAllCurrentMembers: vi.fn() }))
vi.mock('../../src/services/congress', () => ({ getAllCurrentMembers }))

import AllPoliticians from '../../src/components/AllPoliticians'
import LEADERSHIP_TITLES from '../../src/data/leadership'

const member = (bioguideId, name, chamber, state) => ({ bioguideId, name, chamber, state, party: 'Republican' })
const members = [
  member('T000250', 'Thune, John', 'senate', 'SD'),
  member('S001176', 'Scalise, Steve', 'house', 'LA'),
  member('J000289', 'Jordan, Jim', 'house', 'OH'),
]

// January 3, 2027, noon Eastern is 17:00 UTC.
const LAST_SECOND = '2027-01-03T16:59:59Z'
const NOON = '2027-01-03T17:00:00Z'

const openAt = async (now) => {
  vi.setSystemTime(new Date(now))
  render(<HelmetProvider><MemoryRouter><AllPoliticians /></MemoryRouter></HelmetProvider>)
  await screen.findByRole('link', { name: 'John Thune' })
}
const card = (name) => within(screen.getByRole('link', { name }).closest('article'))
const chip = () => screen.queryByRole('button', { name: 'Leadership' })
const shown = () => screen.getAllByRole('article').map((a) => within(a).getAllByRole('link')[0].textContent)

describe('the leaders on the Members page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    getAllCurrentMembers.mockImplementation(async (onBatch) => onBatch(members, true))
  })
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('keep their titles until noon Eastern on January 3, 2027', async () => {
    await openAt(LAST_SECOND)
    expect(card('John Thune').getByText('Senate Majority Leader')).toBeTruthy()
    expect(card('Steve Scalise').getByText('House Majority Leader')).toBeTruthy()
    expect(card('Jim Jordan').queryByText(/Leader|Whip/)).toBeNull()
    fireEvent.click(chip())
    expect(shown()).toEqual(['Steve Scalise', 'John Thune'])
  })

  it('are those of the new Congress from that minute on', async () => {
    await openAt(NOON)
    expect(card('John Thune').getByText('Senate Minority Leader')).toBeTruthy()
    expect(card('Steve Scalise').queryByText(/Leader|Whip/)).toBeNull()
    expect(card('Jim Jordan').getByText('House Minority Leader')).toBeTruthy()
    fireEvent.click(chip())
    expect(shown()).toEqual(['Jim Jordan', 'John Thune'])
  })

  it('change on a page that is left open over noon, with the filter on too', async () => {
    await openAt(LAST_SECOND)
    fireEvent.click(chip())
    expect(shown()).toEqual(['Steve Scalise', 'John Thune'])
    vi.setSystemTime(new Date(NOON))
    act(() => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(shown()).toEqual(['Jim Jordan', 'John Thune'])
    expect(card('John Thune').getByText('Senate Minority Leader')).toBeTruthy()
  })

  it('are nobody, and no filter, in a Congress without a list', async () => {
    const next = Math.max(...Object.keys(LEADERSHIP_TITLES).map(Number)) + 1
    await openAt(Date.UTC(1789 + (next - 1) * 2, 5, 1))
    expect(screen.queryByText(/Leader|Whip|Speaker|pro tempore/)).toBeNull()
    expect(chip()).toBeNull()
    expect(screen.getByRole('button', { name: 'House' })).toBeTruthy()
  })

  it('hold each title once in a Congress', () => {
    for (const titles of Object.values(LEADERSHIP_TITLES)) {
      expect(new Set(Object.values(titles)).size).toBe(Object.keys(titles).length)
    }
  })
})
