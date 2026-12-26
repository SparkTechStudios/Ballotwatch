import { describe, expect, it } from 'vitest'
import { getCurrentCongress, getSeatedCongress } from '../../shared/congressCalendar.js'
import { memberService, serviceSentence, termSpan, votesSinceLeaving } from '../../shared/memberService.js'
import { cases } from '../fixtures/memberService.json'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'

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

  // A member who comes back votes before the public list has them.
  it('calls nobody former who has voted more than a month after their last day', () => {
    const left = [{ congress: 118, chamber: 'house', state: 'NV', district: '4', party: 'R', term_start: '2023-01-03', term_end: '2025-01-03', source: 'congress_legislators' }]
    const now = new Date('2026-12-25T15:00:00Z')
    const status = (lastVote) => memberService(left, now, lastVote).status
    expect(['2024-12-20', '2025-01-03', '2025-02-03', null, undefined, ''].map(status)).toEqual(Array(6).fill('left'))
    expect(['2025-02-04', '2026-12-12', '2026-12-12T15:00:00Z'].map(status)).toEqual(Array(3).fill('unknown'))
    expect(serviceSentence(memberService(left, now, '2026-12-12'))).toBe('')
    // It says nothing about somebody the list has.
    const serving = [...left, { ...left[0], congress: 119, term_start: '2026-12-01', term_end: null }]
    expect(memberService(serving, now, '2026-12-12')).toMatchObject({ status: 'serving', since: '2026-12-01' })
  })

  it('finds the later votes of those who left, and asks about nobody else', async () => {
    const db = makeSupabaseMock()
    const now = new Date('2027-01-03T21:00:00Z')
    const row = (congress, term_end) => ({ congress, chamber: 'house', state: 'AL', district: '1', party: 'R', term_start: `${1789 + (congress - 1) * 2}-01-03`, term_end, source: 'congress_legislators' })
    const rows = new Map([
      ['C001054', [row(118, '2025-01-03')]], // voted again on January 3, 2027
      ['G000359', [row(119, '2026-07-11')]], // a last vote just before they left
      ['T000468', [row(120, null)]], // serves
    ])
    db.responses.votes = tableOf([['C001054', '2024-12-20'], ['C001054', '2027-01-03'], ['G000359', '2026-07-09'], ['T000468', '2027-01-03']].map(([politician_id, voted_at]) => ({ politician_id, voted_at })))
    expect([...await votesSinceLeaving(db, rows, now)]).toEqual([['C001054', '2027-01-03']])
    expect(db.ops('votes', 'or')).toEqual([['or', 'and(politician_id.eq.C001054,voted_at.gt.2025-02-03),and(politician_id.eq.G000359,voted_at.gt.2026-08-11)']])
    db.reset()
    await votesSinceLeaving(db, new Map([['T000468', rows.get('T000468')]]), now)
    expect(db.calls).toEqual([])
    db.responses.votes = { data: null, error: { message: 'connection lost' } }
    await expect(votesSinceLeaving(db, rows, now)).rejects.toThrow('connection lost')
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
