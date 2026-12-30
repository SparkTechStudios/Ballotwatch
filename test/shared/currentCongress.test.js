import { afterEach, describe, expect, it, vi } from 'vitest'
import { getCurrentCongress, getCurrentSession, withinCongress } from '../../shared/congressCalendar.js'
import { currentCongress as openDataCongress } from '../../shared/openData.js'
import { currentCongress as alertsCongress } from '../../server/alerts/canonical'

// A new Congress starts on January 3, not January 1. For two days the old one
// is still sitting, and asking for the new one finds no members or bills.
describe('the current Congress around New Year', () => {
  afterEach(() => vi.useRealTimers())

  const days = [
    ['2026-12-31T12:00:00Z', 119],
    ['2027-01-01T00:00:00Z', 119],
    ['2027-01-02T23:59:59Z', 119],
    ['2027-01-03T00:00:00Z', 120],
    ['2028-01-01T00:00:00Z', 120],
    ['2029-01-02T12:00:00Z', 120],
    ['2029-01-03T12:00:00Z', 121],
  ]

  it.each(days)('%s is in the %ith Congress everywhere', (day, congress) => {
    const now = new Date(day)
    expect(getCurrentCongress(now)).toBe(congress)
    expect(openDataCongress(now)).toBe(congress)
    expect(alertsCongress(now)).toBe(congress)
  })

  it.each([
    ['2025-06-01T00:00:00Z', 1], ['2026-06-01T00:00:00Z', 2], ['2027-01-02T12:00:00Z', 2], ['2027-01-03T12:00:00Z', 1],
  ])('%s is in session %i', (day, session) => expect(getCurrentSession(new Date(day))).toBe(session))

  // January 3, 2027, noon Eastern is 17:00 UTC.
  it.each([
    ['2026-12-01T12:00:00Z', 'public, s-maxage=900, stale-while-revalidate=86400'],
    ['2027-01-03T16:30:00Z', 'public, s-maxage=900, stale-while-revalidate=900'],
    ['2027-01-03T16:59:30Z', 'public, s-maxage=30, stale-while-revalidate=0'],
    ['2027-01-03T17:00:00Z', 'public, s-maxage=900, stale-while-revalidate=86400'],
  ])('a page made at %s is not handed out in the next Congress', (day, header) => {
    expect(withinCongress('public, s-maxage=900, stale-while-revalidate=86400', new Date(day))).toBe(header)
  })

  it('an answer begun before noon and finished after it is not kept', () => {
    const header = (now, began) => withinCongress('public, s-maxage=900, stale-while-revalidate=86400', new Date(now), new Date(began))
    expect(header('2027-01-03T17:00:01Z', '2027-01-03T16:59:59Z')).toBe('public, s-maxage=0, stale-while-revalidate=0')
    expect(header('2027-01-03T16:50:00Z', '2027-01-03T16:49:58Z')).toBe('public, s-maxage=600, stale-while-revalidate=0')
    expect(header('2027-01-03T17:00:03Z', '2027-01-03T17:00:01Z')).toBe('public, s-maxage=900, stale-while-revalidate=86400')
  })

  it('is what callers get when they pass no date', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'))
    expect(openDataCongress()).toBe(119)
    expect(alertsCongress()).toBe(119)
  })
})
