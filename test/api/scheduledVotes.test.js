import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'

const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))

import { withRecordedVotes } from '../../api/_lib/scheduledVotes.js'
import { renderThisWeekBody, thisWeekMarkdown } from '../../api/_lib/renderInfo.js'
import { tellRepLine } from '../../shared/scheduleWords.js'
import { congressGovBillUrl } from '../../src/utils/tellYourRepDraft.js'

// Real votes of December 2026 (and one of January): [bill, roll, day, question, yea, nay].
const SUSPEND = 'On Motion to Suspend the Rules and Pass'
const VOTES = [
  ['119-hr-2270', 20, '2026-12-14', 'On Motion to Recommit', 209, 213],
  ['119-hres-1698', 360, '2026-12-15', 'On Ordering the Previous Question', 212, 211],
  ['119-hres-1698', 361, '2026-12-15', 'On Agreeing to the Resolution', 213, 211],
  ['119-s-4668', 364, '2026-12-15', 'On Passage', 218, 205],
  ['119-s-4668', 365, '2026-12-15', 'On Motion to Commit', 208, 209],
  ['119-s-2440', 381, '2026-12-21', SUSPEND, 159, 173],
  ['119-s-6088', 382, '2026-12-21', SUSPEND, 331, 0],
  ['119-hr-6504', 383, '2026-12-21', 'On Motion to Suspend the Rules and Concur in the Senate Amendments', 182, 150],
]
const item = (billId, title = 'A bill') => {
  const [congress, type, number] = billId.split('-')
  return { item_id: billId, label: `${type} ${number}`, title, category: 'Suspension', bill_id: billId, bill_path: `/bill/${congress}/${type}/${number}` }
}
const week = (day, ids, extra = {}) => ({ week: day, status: 'published', congress: 119, source_url: `https://docs.house.gov/floor/Default.aspx?date=${day}`, items: ids.map((id) => item(id)), ...extra })
const votesOf = (schedule, i = 0) => Object.fromEntries(schedule.weeks[i].items.map((x) => [x.bill_id, x.recorded_vote]))
const page = (schedule) => ({ schedule, votes: null, updatedAt: null })

beforeEach(() => {
  db.reset()
  db.responses.roll_calls = { data: VOTES.map(([bill_id, roll, voted_at, question]) => ({ id: `house-119-2-${roll}`, bill_id, voted_at, question, description: null })) }
  db.responses.roll_call_stats = { data: VOTES.map(([, roll, , , yea, nay]) => ({ roll_call_id: `house-119-2-${roll}`, dem_yea: 0, dem_nay: nay, rep_yea: yea, rep_nay: 0, ind_yea: 0, ind_nay: 0 })) }
})

describe('withRecordedVotes', () => {
  it('reads the votes of every listed bill at once, and only the House\'s', async () => {
    const schedule = await withRecordedVotes({ weeks: [week('2026-12-21', ['119-s-2440', '119-s-6088', '119-s-4035']), week('2026-12-14', ['119-s-4668'])] })
    expect(db.tables()).toEqual(['roll_calls', 'roll_call_stats'])
    expect(db.ops('roll_calls', 'in')).toEqual([['in', 'bill_id', ['119-s-2440', '119-s-6088', '119-s-4035', '119-s-4668']]])
    expect(db.ops('roll_calls', 'gte')).toEqual([['gte', 'voted_at', '2026-12-14']])
    expect(db.ops('roll_calls', 'like')).toEqual([['like', 'id', 'house-%']])
    expect(votesOf(schedule)).toEqual({
      '119-s-2440': {
        roll_call_id: 'house-119-2-381', voted_at: '2026-12-21', question: SUSPEND, on_passage: true,
        tally: { yea: 159, nay: 173 }, result: 'Failed', path: '/vote/119/house/2/381', source_url: 'https://clerk.house.gov/Votes/2026381',
      },
      '119-s-6088': expect.objectContaining({ tally: { yea: 331, nay: 0 }, result: 'Passed' }),
      '119-s-4035': null,
    })
  })

  it('prefers the vote on passage, then the latest vote, and counts only from that week on', async () => {
    const ids = ['119-s-4668', '119-hres-1698', '119-hr-2270', '119-hr-6504']
    const schedule = await withRecordedVotes({ weeks: [week('2026-12-14', ids), week('2026-12-21', ids)] })
    const found = votesOf(schedule)
    expect(found['119-s-4668']).toMatchObject({ roll_call_id: 'house-119-2-364', on_passage: true, result: 'Passed' })   // not the motion after it
    expect(found['119-hres-1698']).toMatchObject({ roll_call_id: 'house-119-2-361', on_passage: true })
    expect(found['119-hr-2270']).toMatchObject({ question: 'On Motion to Recommit', on_passage: false, result: 'Motion rejected' })
    expect(found['119-hr-6504']).toMatchObject({ on_passage: true, result: 'Failed' })   // over half, under two-thirds
    expect(votesOf(schedule, 1)).toEqual({ '119-s-4668': null, '119-hres-1698': null, '119-hr-2270': null, '119-hr-6504': expect.objectContaining({ result: 'Failed' }) })
  })

  it('leaves a count that cannot be right out, with its result', async () => {
    db.responses.roll_call_stats = { data: [{ roll_call_id: 'house-119-2-382', rep_yea: 331, dem_yea: 331 }] }
    const schedule = await withRecordedVotes({ weeks: [week('2026-12-21', ['119-s-6088'])] })
    expect(votesOf(schedule)['119-s-6088']).toMatchObject({ tally: null, result: null })
    expect(renderThisWeekBody(page(schedule))).toContain('Voted on Dec 21 · <a href="/vote/119/house/2/382">House roll call 382</a>')
  })

  // The election of the Speaker is on a person. A row that names a bill anyway is not the vote on that bill.
  it('never takes the election of the Speaker for a vote on a bill', async () => {
    db.responses.roll_calls.data.push({ id: 'house-119-2-390', bill_id: '119-s-4035', voted_at: '2026-12-21', question: 'Election of the Speaker', description: null, official_result: 'Johnson (LA)' }, { id: 'house-119-2-391', bill_id: '119-s-6088', voted_at: '2026-12-21', question: 'Election of the Speaker', description: null, official_result: 'Johnson (LA)' })
    db.responses.roll_call_stats.data.push({ roll_call_id: 'house-119-2-390', rep_yea: 218, dem_nay: 215 })
    const schedule = await withRecordedVotes({ weeks: [week('2026-12-21', ['119-s-4035', '119-s-6088'])] })
    expect(votesOf(schedule)).toEqual({ '119-s-4035': null, '119-s-6088': expect.objectContaining({ roll_call_id: 'house-119-2-382', on_passage: true, result: 'Passed' }) })
    for (const text of [renderThisWeekBody(page(schedule)), thisWeekMarkdown(page(schedule))]) {
      expect(text).toContain('No recorded vote yet')
      expect(text).not.toMatch(/Speaker|Johnson|218/)
    }
    expect(Object.values(votesOf(schedule)).map(tellRepLine)).toEqual(['Tell your rep before the vote', 'Tell your rep what you think'])
  })

  it('says nothing about a week our record does not cover, and reads nothing for it', async () => {
    const schedule = { weeks: [week('2023-05-15', ['118-hr-1'], { congress: 118 }), { week: '2026-12-28', status: 'not_published', congress: null, items: [] }] }
    expect(await withRecordedVotes(schedule)).toEqual(schedule)
    expect(db.tables()).toEqual([])
  })

  it('throws when either read fails, so no caller can say "no vote"', async () => {
    const schedule = { weeks: [week('2026-12-21', ['119-s-2440'])] }
    db.responses.roll_call_stats = { data: null, error: { message: 'down' } }
    await expect(withRecordedVotes(schedule)).rejects.toThrow('down')
    db.responses.roll_calls = { data: null, error: { message: 'down too' } }
    await expect(withRecordedVotes(schedule)).rejects.toThrow('down too')
  })
})

describe('/this-week, as served', () => {
  const ids = ['119-s-2440', '119-s-4035', '119-hr-2270']

  it('says how each bill ended, or that there is no recorded vote yet', async () => {
    const schedule = await withRecordedVotes({ weeks: [week('2026-12-14', ids)] })
    const html = renderThisWeekBody(page(schedule))
    expect(html).toContain('Suspension · Failed · 159 yes, 173 no · <a href="/vote/119/house/2/381">House roll call 381</a></p>')
    expect(html).toContain('Suspension · No recorded vote yet · <a href="https://www.congress.gov/bill/119th-congress/senate-bill/4035" rel="noopener noreferrer">Congress.gov</a></p>')
    // The step is named: a bill that was not sent back is not a rejected bill.
    expect(html).toContain('On Motion to Recommit · Motion rejected · 209 yes, 213 no')
    expect(html).toContain('Many bills pass by voice, with no recorded vote.')
    expect(html).not.toMatch(/Not voted on yet|Coming up|couldn’t check/)

    const md = thisWeekMarkdown(page(schedule))
    expect(md).toContain('A bill (Failed, 159 yea, 173 nay, [House roll call 381](https://www.ballotwatch.io/vote/119/house/2/381))')
    expect(md).toContain('A bill (No recorded vote yet, [Congress.gov](https://www.congress.gov/bill/119th-congress/senate-bill/4035))')
    expect(md).toContain('A bill (On Motion to Recommit, Motion rejected, 209 yea, 213 nay, ')
    expect(md).toContain('Many bills pass by voice, with no recorded vote.')
  })

  it('says neither "voted" nor "not voted" when the votes could not be checked', () => {
    const unchecked = page({ weeks: [week('2026-12-14', ids)] })
    for (const text of [renderThisWeekBody(unchecked), thisWeekMarkdown(unchecked)]) {
      expect(text).toContain('We couldn’t check for votes on these bills right now.')
      expect(text).not.toMatch(/no recorded vote yet|not voted|voted on|Passed|Failed/i)
      for (const id of ids) expect(text).toContain(congressGovBillUrl(...id.split('-')))
    }
  })
})
