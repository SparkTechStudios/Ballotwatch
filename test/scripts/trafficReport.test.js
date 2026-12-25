// Value: protects=the weekly numbers `npm run traffic` prints, BallotWatch's main one included;
//   fails_when=a lookup lands in another week than the site counted it in, or a week without counting reads as zero; why_new=the first version mixed two calendars;
//   seam=pure functions; no_claim=Vercel's own numbers
import { describe, expect, it } from 'vitest'
import { byWeek, mondayOf } from '../../scripts/traffic-report.mjs'

describe('npm run traffic', () => {
  it('starts weeks on Monday', () => {
    expect(['2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04'].map(mondayOf)).toEqual(['2026-12-21', '2026-12-28', '2026-12-28', '2027-01-04'])
  })

  it('adds up each week, newest first, from the week counting began', () => {
    const lookup = (day, eventName, n) => ({ day, eventName, n })
    expect(byWeek({
      first: '2026-12-07', today: '2027-01-05',
      people: [{ day: '2026-12-27', n: 4 }, { day: '2026-12-28', n: 5 }, { day: '2026-12-29', n: 2 }],
      events: [lookup('2026-12-27', 'lookup_first', 3), lookup('2026-12-28', 'lookup_returned', 1), lookup('2026-12-30', 'lookup_again', 2), lookup('2026-12-30', 'signed_in', 9)],
    })).toEqual({
      '2027-01-04': { people: 0, lookups: 0, returned: 0 },
      '2026-12-28': { people: 7, lookups: 3, returned: 1 },
      '2026-12-21': { people: 4, lookups: 3, returned: 0 },
    })
  })
})
