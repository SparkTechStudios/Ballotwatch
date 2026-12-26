import { describe, expect, it } from 'vitest'
import { getCurrentCongress, getSeatedCongress } from '../../shared/congressCalendar.js'
import { memberService, serviceSentence, termSpan } from '../../shared/memberService.js'
import { cases } from '../fixtures/memberService.json'

// The iPhone app runs the same file through its own copy of the rule
// (ios/BallotWatchTests/MemberServiceTests.swift).

describe('who serves, since when and until when', () => {
  it.each(cases.map((c) => [c.name, c]))('%s', (_name, { now, rows, expect: answer }) => {
    const s = memberService(rows, new Date(now))
    expect({
      status: s.status,
      since: s.since,
      until: s.until,
      earlier: s.earlier,
      years: s.years,
      seat: s.seat && [s.seat.congress, s.seat.chamber],
      seat_since: s.seatSince,
      awaiting: s.awaiting,
      sentence: serviceSentence(s),
      spans: rows.slice(-2).map((row) => termSpan(row, s)),
    }).toEqual(answer)
  })

  it('does not depend on the order of the rows', () => {
    for (const { now, rows } of cases) {
      const at = new Date(now)
      expect(memberService([...rows].reverse(), at)).toEqual(memberService(rows, at))
    }
  })

  // A page that forgets to read `source` must not call anybody serving, and
  // nobody without dates may be called former.
  it('makes no claim about an open row when it does not know who stands behind it', () => {
    const open = [{ congress: 119, chamber: 'senate', state: 'SC', district: null, party: 'R', term_start: '2025-01-03', term_end: null }]
    expect(memberService(open, new Date('2026-12-25T15:00:00Z'))).toMatchObject({ status: 'unknown', since: null, until: null, years: null })
    expect(memberService(undefined).status).toBe('unknown')
  })

  it('never says why somebody left', () => {
    for (const { now, rows } of cases) {
      expect(serviceSentence(memberService(rows, new Date(now)))).not.toMatch(/resign|died|death|defeat|retire|former/i)
    }
  })
})

describe('the Congress that sits', () => {
  it('changes at noon Eastern on January 3, hours after the site calendar turns', () => {
    const early = new Date('2027-01-03T16:59:59Z')
    expect([getCurrentCongress(early), getSeatedCongress(early)]).toEqual([120, 119])
    expect(getSeatedCongress(new Date('2027-01-03T17:00:00Z'))).toBe(120)
    expect(getSeatedCongress(new Date('2028-12-31T00:00:00Z'))).toBe(120)
    expect(getSeatedCongress(new Date('2025-01-03T16:00:00Z'))).toBe(118)
  })
})
