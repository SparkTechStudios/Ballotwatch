import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FUNDING, deadlineEnd } from '../../shared/funding.js'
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
    at('2026-12-25T12:00:00-05:00')
    const { calculateShutdownRisk } = await import('../../src/services/shutdown.js')
    expect(calculateShutdownRisk()).toMatchObject({ level: 'low', billsSigned: 2, daysUntilDeadline: 84, nextDeadline: { date: '2027-03-19' } })
  })

  it('funding lasts until the end of the last day', async () => {
    const { calculateShutdownRisk, getCountdown } = await import('../../src/services/shutdown.js')
    at('2027-03-19T12:00:00-04:00')
    expect(calculateShutdownRisk().level).not.toBe('shutdown')
    expect(getCountdown('2027-03-19')).toMatchObject({ days: 0, hours: 12, expired: false })
  })

  it('that day ends in Washington, in summer and in winter, wherever the reader is', () => {
    expect(deadlineEnd('2027-03-19').toISOString()).toBe('2027-03-20T04:00:00.000Z')
    expect(deadlineEnd('2026-12-11').toISOString()).toBe('2026-12-12T05:00:00.000Z')
  })

  it('does not skip ahead to a later deadline when one passes unchecked', async () => {
    at('2027-03-20T00:00:01-04:00')
    const { calculateShutdownRisk, getCountdown } = await import('../../src/services/shutdown.js')
    const { nextDeadline } = calculateShutdownRisk()
    expect(nextDeadline.date).toBe('2027-03-19')
    expect(getCountdown(nextDeadline.date).expired).toBe(true)
  })

  it('an update on the last day does not skip that day either', async () => {
    at('2027-03-19T12:00:00-04:00')
    const { calculateShutdownRisk, FUNDING_DEADLINES } = await import('../../src/services/shutdown.js')
    expect(calculateShutdownRisk({ ...FUNDING_DEADLINES, lastUpdated: '2027-03-19' }).nextDeadline.date).toBe('2027-03-19')
  })

  it('claims nothing when no deadline is left on the list', async () => {
    const { calculateShutdownRisk, FUNDING_DEADLINES } = await import('../../src/services/shutdown.js')
    const deadlines = FUNDING_DEADLINES.deadlines.map((d) => ({ ...d, settled: true }))
    expect(calculateShutdownRisk({ ...FUNDING_DEADLINES, deadlines })).toMatchObject({ level: 'unknown', nextDeadline: null })
  })

  it('signed bills lower the risk', async () => {
    at('2027-03-10T12:00:00-05:00')
    const { calculateShutdownRisk, FUNDING_DEADLINES } = await import('../../src/services/shutdown.js')
    const risk = (status) => calculateShutdownRisk({ ...FUNDING_DEADLINES, appropriationsBills: FUNDING_DEADLINES.appropriationsBills.map((b) => ({ ...b, status })) }).score
    expect(risk('signed')).toBeLessThan(risk('cr'))
  })

  it('never says that all bills are signed while some are not', async () => {
    at('2026-12-28T12:00:00-05:00')
    const { calculateShutdownRisk, FUNDING_DEADLINES } = await import('../../src/services/shutdown.js')
    const signed = (n) => calculateShutdownRisk({ ...FUNDING_DEADLINES, appropriationsBills: FUNDING_DEADLINES.appropriationsBills.map((b, i) => ({ ...b, status: i < n ? 'signed' : 'cr' })) }).level
    expect([5, 11, 12].map(signed)).toEqual(['low', 'low', 'funded'])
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
  const today = new Date('2026-12-25T12:00:00-05:00')

  it('is quiet about laws that spend nothing', () => {
    expect(whatChanged([], FUNDING, today)).toEqual([])
    expect(whatChanged([{ law: '119-166', titles: ['Post Office Naming Act', 'To authorize appropriations for the Coast Guard.'] }], FUNDING, today)).toEqual([])
  })

  // The titles Congress.gov has for Public Laws 118-158 and 118-47. Neither is listed there under a name that says it spends.
  it('speaks up about a new spending law, whatever name it is listed under', () => {
    const found = whatChanged([
      { law: '119-170', titles: ['American Relief Act, 2025', 'Making further continuing appropriations for the fiscal year ending September 30, 2025, and for other purposes.'] },
      { law: '120-2', titles: ['Udall Foundation Reauthorization Act of 2023', 'Further Consolidated Appropriations Act, 2024'] },
    ], FUNDING, today)
    expect(found).toEqual([expect.stringContaining('119-170'), expect.stringContaining('120-2')])
  })

  it('speaks up when the next deadline passed, not before', () => {
    expect(whatChanged([], FUNDING, new Date('2027-03-19T23:59:59-04:00'))).toEqual([])
    expect(whatChanged([], FUNDING, new Date('2027-03-20T00:00:00-04:00'))).toEqual([expect.stringContaining('2027-03-19')])
  })
})
