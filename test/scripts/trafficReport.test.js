// Value: protects=the weekly numbers `npm run traffic` prints, BallotWatch's main one included;
//   fails_when=a lookup lands in another week than the site counted it in, a week without counting reads as zero, a second lookup in a week reads as another person, or an account made elsewhere hides who stopped after a lookup;
//   why_new=the first version mixed two calendars, and the next one showed lookups, not people;
//   seam=pure functions; no_claim=Vercel's own numbers
import { describe, expect, it } from 'vitest'
import { byWeek, mondayOf, thisWeek } from '../../scripts/traffic-report.mjs'

describe('npm run traffic', () => {
  it('starts weeks on Monday', () => {
    expect(['2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04'].map(mondayOf)).toEqual(['2026-12-21', '2026-12-28', '2026-12-28', '2027-01-04'])
  })

  it('adds up each week, newest first, from the week counting began', () => {
    const signUp = (day, eventName, n, from = 'lookup') => ({ day, eventName, n, "eventData/'from'": from })
    const lookup = (day, eventName, n) => ({ day, eventName, n })
    expect(byWeek({
      first: '2026-12-07', today: '2027-01-05',
      people: [{ day: '2026-12-27', n: 4 }, { day: '2026-12-28', n: 5 }, { day: '2026-12-29', n: 2 }],
      events: [lookup('2026-12-27', 'lookup_first', 3), lookup('2026-12-28', 'lookup_returned', 1), lookup('2026-12-30', 'lookup_again', 2), lookup('2026-12-30', 'signed_in', 9)],
      signUps: [
        signUp('2026-12-28', 'signup_opened', 5), signUp('2026-12-29', 'signed_up', 1), signUp('2027-01-04', 'signed_up', 1),
        signUp('2026-12-28', 'signup_opened', 9, 'other'), signUp('2026-12-28', 'signed_up', 3, 'other'), signUp('2026-12-28', 'signed_up', 1, ''),
      ],
    })).toEqual({
      '2027-01-04': { people: 0, lookups: 0, lookedUp: 0, returned: 0, openedSignUp: 0, stoppedAtSignUp: 0 },
      '2026-12-28': { people: 7, lookups: 3, lookedUp: 1, returned: 1, openedSignUp: 5, stoppedAtSignUp: 4 },
      '2026-12-21': { people: 4, lookups: 3, lookedUp: 3, returned: 0, openedSignUp: 0, stoppedAtSignUp: 0 },
    })
  })

  it('begins with this week: who looked up a representative, who came back for it, and who stopped at the sign-up', () => {
    expect(thisWeek({
      '2026-12-28': { lookedUp: 12, returned: 5, openedSignUp: 8, stoppedAtSignUp: 7 },
      '2026-12-21': { lookedUp: 1, returned: 0, openedSignUp: 0, stoppedAtSignUp: 0 },
    })).toBe(`This week, since Monday 2026-12-28
  People who looked up their representatives: 12
  Of these, had also done so in an earlier week: 5
  People who opened the sign-up from Find my reps: 8
  Of these, made no account: 7`)
  })
})
