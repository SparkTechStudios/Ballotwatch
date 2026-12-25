import { describe, it, expect, afterEach } from 'vitest'
import { recordDate } from '../../src/utils/recordDate.js'

const zone = process.env.TZ
afterEach(() => { process.env.TZ = zone })

describe('recordDate', () => {
  it('shows the official day in every time zone', () => {
    for (const tz of ['America/New_York', 'America/Los_Angeles', 'Pacific/Honolulu', 'UTC', 'Asia/Tokyo']) {
      process.env.TZ = tz
      expect(recordDate('2026-12-20')).toBe('Dec 20, 2026')
      expect(recordDate('2026-06-02', { month: 'long', day: 'numeric', year: 'numeric' })).toBe('June 2, 2026')
    }
  })

  it('shows a real moment in the reader’s own time zone', () => {
    process.env.TZ = 'America/New_York'
    expect(recordDate('2026-12-20T02:00:00Z')).toBe('Dec 19, 2026')
  })

  it('shows nothing for a missing or unreadable date', () => {
    expect(recordDate(null)).toBe('')
    expect(recordDate('soon')).toBe('')
  })
})
