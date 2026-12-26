import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'
import ShutdownTracker from '../../src/components/ShutdownTracker'
import ShutdownBanner from '../../src/components/ShutdownBanner'

vi.mock('axios', () => ({ default: { create: () => ({ get: async () => ({ data: { bills: [] } }), interceptors: { request: { use() {} } } }) } }))
vi.mock('../../src/services/apiProxy', () => ({ CONGRESS_PROXY_BASE: '', LAST_UPDATED_FIRST: 'updateDate desc', installProxyPaths: () => {} }))

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const stat = (label) => screen.getByText(label).closest('.progress-stat')?.querySelector('.progress-stat__number').textContent
const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms))

it('a page left open follows the clock, and stops claiming anything when the deadline passes', async () => {
  vi.setSystemTime(new Date('2027-03-15T23:58:00-04:00'))
  const { container } = render(<HelmetProvider><MemoryRouter><ShutdownBanner /><ShutdownTracker /></MemoryRouter></HelmetProvider>)
  await wait(0)
  const summary = () => container.querySelector('.status-card__summary')?.textContent
  expect(summary()).toContain('4 days')
  expect(stat('Passed one chamber')).toBe('0') // the Congress that passed two of them has ended
  expect(screen.getAllByText('Covered by CR')).toHaveLength(11) // ten bills and their count

  await wait(3 * 60_000)
  expect(summary()).toContain('3 days')

  vi.setSystemTime(new Date('2027-03-20T00:00:00-04:00'))
  await wait(60_000)
  expect(summary()).toBeUndefined()
  expect(container.querySelector('.shutdown-banner')).toBeNull()
  expect(screen.getByRole('note').textContent).toContain('A funding deadline has passed')
  expect(screen.queryByText('Covered by CR')).toBeNull()
  expect(screen.getAllByText('Stopgap Ended')).toHaveLength(10)
})

it('shows which bills one chamber passed, until that Congress ends', async () => {
  for (const [time, count] of [['2026-12-25T12:00:00-05:00', '2'], ['2027-01-04T12:00:00-05:00', '0']]) {
    vi.setSystemTime(new Date(time))
    const { unmount } = render(<HelmetProvider><MemoryRouter><ShutdownTracker /></MemoryRouter></HelmetProvider>)
    await wait(0)
    expect(stat('Passed one chamber')).toBe(count)
    unmount()
  }
})
