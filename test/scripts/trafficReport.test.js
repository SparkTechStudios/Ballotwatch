// Value: protects=the weekly numbers `npm run traffic` prints, BallotWatch's main one included;
//   fails_when=a lookup lands in another week than the site counted it in, a week without counting reads as zero, a second lookup in a week reads as another person, or an account made elsewhere hides who stopped after a lookup;
//   why_new=the first version mixed two calendars, and the next one showed lookups, not people;
//   seam=pure functions; no_claim=Vercel's own numbers
import { describe, expect, it } from 'vitest'
import { byWeek, mondayOf, peopleAndPrograms, probablyProgram, thisWeek } from '../../scripts/traffic-report.mjs'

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
      '2027-01-04': { people: 0, probablyPrograms: 0, lookups: 0, lookedUp: 0, returned: 0, openedSignUp: 0, stoppedAtSignUp: 0 },
      '2026-12-28': { people: 7, probablyPrograms: 0, lookups: 3, lookedUp: 1, returned: 1, openedSignUp: 5, stoppedAtSignUp: 4 },
      '2026-12-21': { people: 4, probablyPrograms: 0, lookups: 3, lookedUp: 3, returned: 0, openedSignUp: 0, stoppedAtSignUp: 0 },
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
  Of these, made no account (an estimate): 7`)
  })

  // What Vercel answered for December 25 to 27, 2026, at 16:00 UTC on the 27th.
  // On the 25th one Mac came from two sites, so its rows add up to one too many.
  const people = [{ day: '2026-12-25', n: 3 }, { day: '2026-12-26', n: 5 }, { day: '2026-12-27', n: 19 }]
  const computer = (day, osName, referrerHostname, n) => ({ day, osName, referrerHostname, n })
  const computers = [
    computer('2026-12-25', 'Mac', '', 2), computer('2026-12-25', 'Mac', 'search.example.com', 1), computer('2026-12-25', 'Windows', '', 1),
    computer('2026-12-26', 'Mac', '', 2), computer('2026-12-26', 'GNU/Linux', 'google.com', 2), computer('2026-12-26', 'Android', 'google.com', 1),
    computer('2026-12-27', 'GNU/Linux', 'google.com', 16), computer('2026-12-27', 'Mac', '', 2), computer('2026-12-27', 'Windows', '', 1),
  ]

  it('shows people and probable programs on two lines: the 27 of December 25 to 27 are 9 and 18', () => {
    expect(peopleAndPrograms(people, computers)).toBe('People: 9\nProbably programs: 18')
  })

  it('sets the programs apart in their week, and leaves the number of everybody as it was', () => {
    expect(byWeek({ first: '2026-12-21', today: '2026-12-27', people, events: [], computers })).toEqual({
      '2026-12-21': { people: 27, probablyPrograms: 18, lookups: 0, lookedUp: 0, returned: 0, openedSignUp: 0, stoppedAtSignUp: 0 },
    })
  })

  it('takes only a Linux desktop from a search engine for a program', () => {
    const from = (osName, ...sites) => sites.map((referrerHostname) => probablyProgram({ osName, referrerHostname }))
    expect(from('GNU/Linux', 'google.com', 'www.google.co.uk', 'bing.com', 'duckduckgo.com', 'search.brave.com')).toEqual([true, true, true, true, true])
    expect(from('GNU/Linux', '', undefined, 'mail.google.com', 'news.ycombinator.com')).toEqual([false, false, false, false])
    expect(['Mac', 'Windows', 'Android', 'iOS', 'Chrome OS'].flatMap((osName) => from(osName, 'google.com'))).toEqual([false, false, false, false, false])
  })
})
