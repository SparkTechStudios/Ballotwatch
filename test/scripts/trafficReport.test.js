// Value: protects=the weekly numbers `npm run traffic` prints, BallotWatch's main one included;
//   fails_when=a lookup lands in another week than the site counted it in, a week without counting reads as zero, or somebody who looks twice in a week counts as two people;
//   why_new=the first version mixed two calendars, and the next one printed lookups but not people;
//   seam=pure functions; no_claim=Vercel's own numbers
import { describe, expect, it } from 'vitest'
import { asText, byWeek, mondayOf } from '../../scripts/traffic-report.mjs'

describe('npm run traffic', () => {
  it('starts weeks on Monday', () => {
    expect(['2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04'].map(mondayOf)).toEqual(['2026-12-21', '2026-12-28', '2026-12-28', '2027-01-04'])
  })

  it('adds up each week, newest first, from the week counting began', () => {
    const count = (day, eventName, n) => ({ day, eventName, n })
    expect(byWeek({
      first: '2026-12-07', today: '2027-01-05',
      people: [{ day: '2026-12-27', n: 4 }, { day: '2026-12-28', n: 5 }, { day: '2026-12-29', n: 2 }],
      events: [
        count('2026-12-27', 'lookup_first', 3), count('2026-12-28', 'lookup_first', 4), count('2026-12-28', 'lookup_returned', 1),
        count('2026-12-30', 'lookup_again', 2), count('2026-12-30', 'signed_in', 9), count('2026-12-30', 'signup_opened', 8),
      ],
      signUps: [count('2026-12-28', 'signup_opened', 3), count('2026-12-29', 'signup_opened', 2), count('2026-12-29', 'signed_up', 1), count('2027-01-04', 'signed_up', 1)],
    })).toEqual({
      '2027-01-04': { people: 0, lookups: 0, lookedUp: 0, returned: 0, signUpOpened: 0, signUpStopped: 0 },
      '2026-12-28': { people: 7, lookups: 7, lookedUp: 5, returned: 1, signUpOpened: 5, signUpStopped: 4 },
      '2026-12-21': { people: 4, lookups: 3, lookedUp: 3, returned: 0, signUpOpened: 0, signUpStopped: 0 },
    })
  })

  it('says at the top how many people looked up a representative this week, came back, and stopped at the sign-up', () => {
    const text = asText({
      from: '2026-12-21', to: '2026-12-30', returnedToLookUp: 5,
      weeks: {
        '2026-12-28': { people: 40, lookups: 20, lookedUp: 12, returned: 5, signUpOpened: 9, signUpStopped: 7 },
        '2026-12-21': { people: 6, lookups: 1, lookedUp: 1, returned: 0, signUpOpened: 0, signUpStopped: 0 },
      },
      weeksSinceFirstLookup: { 1: 4, 3: 1 },
      signUpOpened: { lookup: 6, other: 3 }, signUpFinished: { lookup: 1, other: 1 },
      peopleFrom: {}, viewsByKind: {},
    })
    expect(text).toContain(`This week, since Monday 2026-12-28:
      12  people looked up their representatives
       5  of them had done so in an earlier week
       7  people stopped at the sign-up: they opened it and made no account`)
    expect(text).toMatch(/2026-12-21 +6 +1 +1 +0 +0 +0\n/)
    expect(text).toContain('Weeks since the first lookup, for everyone who came back: 4 after 1 week, 1 after 3 weeks')
    expect(text).toContain('Sign-up: 9 opened it, 6 of them after a lookup. 2 made an account, 1 of them after a lookup')
  })
})
