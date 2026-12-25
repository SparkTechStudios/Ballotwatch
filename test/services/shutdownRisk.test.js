import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FUNDING } from '../../shared/funding.js'
import { whatChanged } from '../../scripts/check-funding.mjs'

vi.mock('axios', () => ({
  default: {
    create: vi.fn(() => ({ get: vi.fn() })),
  },
}))

const at = (time) => vi.setSystemTime(new Date(time))
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('calculateShutdownRisk', () => {
  it('counts to the next deadline, not one that was already met', async () => {
    at('2026-12-25T12:00:00')
    const { calculateShutdownRisk } = await import('../../src/services/shutdown.js')
    expect(calculateShutdownRisk()).toMatchObject({ level: 'low', billsSigned: 2, daysUntilDeadline: 84, nextDeadline: { date: '2027-03-19' } })
  })

  it('funding lasts until the end of the last day', async () => {
    const { calculateShutdownRisk, getCountdown } = await import('../../src/services/shutdown.js')
    at('2027-03-19T12:00:00')
    expect(calculateShutdownRisk().level).not.toBe('shutdown')
    expect(getCountdown('2027-03-19')).toMatchObject({ days: 0, hours: 11, expired: false })
  })

  it('does not skip ahead to a later deadline when one passes unchecked', async () => {
    at('2027-03-20T00:00:01')
    const { calculateShutdownRisk, getCountdown } = await import('../../src/services/shutdown.js')
    const { nextDeadline } = calculateShutdownRisk()
    expect(nextDeadline.date).toBe('2027-03-19')
    expect(getCountdown(nextDeadline.date).expired).toBe(true)
  })

  it('has a status for each of the 12 bills, and an ending for every one a stopgap covers', async () => {
    const { FUNDING_DEADLINES } = await import('../../src/services/shutdown.js')
    expect(FUNDING_DEADLINES.appropriationsBills).toHaveLength(12)
    expect(FUNDING_DEADLINES.appropriationsBills.filter((b) => b.status === 'cr')).toHaveLength(10)
    const dates = FUNDING.deadlines.map((d) => d.date)
    expect(dates).toEqual([...dates].sort())
  })
})

describe('the daily check of the shutdown page', () => {
  const law = (number, title) => ({ title, laws: [{ number, type: 'Public Law' }] })
  const today = new Date('2026-12-25T12:00:00')
  const known = law('119-163', 'Further Continuing Appropriations, and Extensions Act, 2027')

  it('is quiet when nothing changed', () => {
    expect(whatChanged([known, law('119-166', 'Post Office Naming Act'), law('119-103', 'Continuing Appropriations Act, 2027')], FUNDING, today)).toEqual([])
  })

  it('speaks up about a new spending law, also from the next Congress', () => {
    const found = whatChanged([known, law('119-170', 'Defense Appropriations Act, 2027'), law('120-2', 'Consolidated Appropriations Act, 2027')], FUNDING, today)
    expect(found).toEqual([expect.stringContaining('119-170'), expect.stringContaining('120-2')])
  })

  it('speaks up when the next deadline passed', () => {
    expect(whatChanged([known], FUNDING, new Date('2027-03-20T00:00:01'))).toEqual([expect.stringContaining('2027-03-19')])
  })
})
