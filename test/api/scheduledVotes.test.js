import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'
import ACTIONS from '../fixtures/weekOfDecember21.json'

const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))

import { withRecordedVotes } from '../../api/_lib/scheduledVotes.js'
import { provenSteps, _resetOfficialSteps } from '../../api/_lib/officialSteps.js'
import { renderThisWeekBody, thisWeekMarkdown } from '../../api/_lib/renderInfo.js'
import { howFar, tellRepLine } from '../../shared/scheduleWords.js'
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

// Congress.gov. A bill still waits for the House unless a test says otherwise.
const WAITING = [{ actionDate: '2026-12-21', text: 'DEBATE - The House proceeded with forty minutes of debate on the motion to suspend the rules and pass the bill.' }, { actionDate: '2026-03-03', text: 'Introduced in Senate' }]
const congress = vi.fn()
const billIn = (url) => /\/bill\/([^?]+)\/actions\?/.exec(url)[1].replaceAll('/', '-')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T15:00:00Z') })
  vi.stubEnv('CONGRESS_API_KEY', 'test-key')
  vi.stubGlobal('fetch', congress.mockReset().mockImplementation(async () => Response.json({ actions: WAITING })))
  _resetOfficialSteps()
  db.reset()
  db.responses.roll_calls = { data: VOTES.map(([bill_id, roll, voted_at, question]) => ({ id: `house-119-2-${roll}`, bill_id, voted_at, question, description: null })) }
  db.responses.roll_call_stats = { data: VOTES.map(([, roll, , , yea, nay]) => ({ roll_call_id: `house-119-2-${roll}`, dem_yea: 0, dem_nay: nay, rep_yea: yea, rep_nay: 0, ind_yea: 0, ind_nay: 0 })) }
})

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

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
    expect(Object.values(votesOf(schedule)).map((v) => tellRepLine(v, []))).toEqual(['Tell your rep before the vote', 'Tell your rep what you think'])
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
    expect(html).toContain('Suspension · Failed · 159 yes, 173 no · <a href="/vote/119/house/2/381">House roll call 381</a> · <a href="https://www.congress.gov/bill/119th-congress/senate-bill/2440" rel="noopener noreferrer">Congress.gov</a></p>')
    expect(html).toContain('Suspension · No recorded vote yet · <a href="https://www.congress.gov/bill/119th-congress/senate-bill/4035" rel="noopener noreferrer">Congress.gov</a></p>')
    // The step is named: a bill that was not sent back is not a rejected bill.
    expect(html).toContain('On Motion to Recommit · Motion rejected · 209 yes, 213 no')
    expect(html).toContain('Many bills pass by voice, with no recorded vote.')
    expect(html).not.toMatch(/Not voted on yet|Coming up|couldn’t check/)

    const md = thisWeekMarkdown(page(schedule))
    expect(md).toContain('A bill (Failed, 159 yea, 173 nay, [House roll call 381](https://www.ballotwatch.io/vote/119/house/2/381), [Congress.gov](https://www.congress.gov/bill/119th-congress/senate-bill/2440))')
    expect(md).toContain('A bill (No recorded vote yet, [Congress.gov](https://www.congress.gov/bill/119th-congress/senate-bill/4035))')
    expect(md).toContain('A bill (On Motion to Recommit, Motion rejected, 209 yea, 213 nay, ')
    expect(md).toContain('Many bills pass by voice, with no recorded vote.')
  })

  it('carries every bill of both weeks, with its link and its result', async () => {
    const all = Array.from({ length: 78 }, (_, i) => `119-hr-${9001 + i}`)
    const schedule = await withRecordedVotes({ weeks: [week('2026-12-14', [...all, '119-s-2440']), week('2026-12-21', ['119-s-6088'])] })
    const html = renderThisWeekBody(page(schedule))
    const md = thisWeekMarkdown(page(schedule))
    for (const id of [...all, '119-s-2440', '119-s-6088']) {
      const path = `/bill/${id.replaceAll('-', '/')}`
      expect(html).toContain(`<a href="${path}">`)
      expect(md).toContain(`(https://www.ballotwatch.io${path})`)
    }
    for (const text of [html, md]) {
      expect(text).toContain('House roll call 381')
      expect(text).toContain('House roll call 382')
      expect(text).toContain('https://docs.house.gov/floor/Default.aspx?date=2026-12-14')
      expect(text).not.toMatch(/\d+ more/)
    }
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

// Value: protects=a bill that passed without a count is never called open; fails_when=its official steps are not read, or say more than they prove;
//   why_new=13 of the 16 bills of December 21, 2026 said "before the vote" after the House had passed them; seam=fetch and the database; no_claim=that Congress.gov is right
describe('what happened to a bill without a counted vote', () => {
  const ids = Object.keys(ACTIONS)
  const saved = async (url) => Response.json({ actions: ACTIONS[billIn(url)] })
  const load = (monday = '2026-12-21', bills = ids, wait) => withRecordedVotes({ weeks: [week(monday, bills)] }, wait)
  const stepsOf = (schedule) => schedule.weeks[0].items.map((i) => i.official_steps)

  it('says how far each of the 16 bills of December 21 got', async () => {
    congress.mockImplementation(saved)
    const md = thisWeekMarkdown(page(await load()))
    const said = Object.fromEntries(md.split('\n').filter((l) => l.startsWith('- [')).map((l) => [/^- \[(.*?)\]/.exec(l)[1], l.slice(l.indexOf('A bill (') + 8, l.indexOf(', [Congress.gov](https://www.congress.gov/bill/119th-congress/'))]))
    const voice = 'Passed by voice vote, December 21'
    const presented = `${voice}, With the President since December 22`
    const roll = (n) => `[House roll call ${n}](https://www.ballotwatch.io/vote/119/house/2/${n})`
    expect(said).toEqual({
      's 4035': presented, 's 1262': presented, 's 277': presented, 'hr 8770': presented, 's 296': presented, 's 620': presented, 's 1514': presented, 's 282': presented, 's 3467': presented, 's 71': presented, 's 5691': presented,
      's 3923': voice, 'hres 1705': voice,
      's 2440': `Failed, 159 yea, 173 nay, ${roll(381)}`,
      'hr 6504': `Failed, 182 yea, 150 nay, ${roll(383)}`,
      's 6088': `Passed, 331 yea, 0 nay, ${roll(382)}, With the President since December 21`,
    })
    expect(md).not.toMatch(/No recorded vote yet|couldn’t check/)
  })

  it('counts only from the week on, asks nothing about a week to come, and leaves old weeks out', async () => {
    congress.mockImplementation(saved)
    expect(stepsOf(await load('2026-12-22', ['119-s-4035']))).toEqual([[{ step: 'with_president', how: null, date: '2026-12-22' }]])
    congress.mockClear()
    expect(stepsOf(await load('2026-12-28', ['119-s-4035']))).toEqual([[]])
    expect(stepsOf(await load('2026-11-16', ['119-s-4035']))).toEqual([undefined])
    expect(congress).not.toHaveBeenCalled()
  })

  it('keeps an answer for an hour and a failure for a minute, and never takes silence for "no vote"', async () => {
    congress.mockImplementation(async (url) => (billIn(url) === '119-s-71' ? new Response('', { status: 503 }) : saved(url)))
    const schedule = await load('2026-12-21', ['119-s-3923', '119-s-71'])
    expect(stepsOf(schedule)).toEqual([[{ step: 'passed', how: 'by voice vote', date: '2026-12-21' }], null])
    const html = renderThisWeekBody(page(schedule))
    expect(html).toContain('We couldn’t check Congress.gov right now · <a href="https://www.congress.gov/bill/119th-congress/senate-bill/71"')
    expect(html).not.toContain('No recorded vote yet')
    expect(tellRepLine(null, null)).toBe('Tell your rep what you think')
    await load('2026-12-21', ['119-s-3923', '119-s-71'])
    expect(congress).toHaveBeenCalledTimes(2)
    vi.setSystemTime(new Date('2026-12-23T15:01:01Z'))
    await load('2026-12-21', ['119-s-3923', '119-s-71'])
    expect(congress).toHaveBeenCalledTimes(3)
    vi.setSystemTime(new Date('2026-12-23T16:00:01Z'))
    await load('2026-12-21', ['119-s-3923'])
    expect(congress).toHaveBeenCalledTimes(4)
  })

  it('says the official result of a counted vote whose count is missing', async () => {
    congress.mockImplementation(saved)
    db.responses.roll_call_stats = { data: [] }
    const md = thisWeekMarkdown(page(await load('2026-12-21', ['119-s-2440'])))
    expect(md).toContain('A bill (Voted on Dec 21, [House roll call 381](https://www.ballotwatch.io/vote/119/house/2/381), Failed, December 21, ')
  })

  it('does not wait for a slow answer longer than it may', async () => {
    congress.mockImplementation(() => new Promise(() => {}))
    expect(stepsOf(await load('2026-12-21', ['119-s-71'], 5))).toEqual([null])
  })

  it('says it could not check when Congress.gov has more steps since that Monday than it sent', async () => {
    const senate = Array(250).fill({ actionDate: '2026-12-22', text: 'Considered by Senate.' })
    congress.mockImplementation(async () => Response.json({ actions: senate, pagination: { count: 251 } }))
    expect(stepsOf(await load('2026-12-21', ['119-s-71']))).toEqual([null])
    // Steps left out from before that Monday change nothing.
    _resetOfficialSteps()
    congress.mockImplementation(async () => Response.json({ actions: ACTIONS['119-s-71'].concat(WAITING), pagination: { count: 251 } }))
    expect(stepsOf(await load('2026-12-21', ['119-s-71']))[0]).toHaveLength(2)
  })

  // Real steps of H.R. 1, H.R. 131, H.J. Res. 228 and H. Res. 1699.
  it.each([
    ['2025-06-30', [['2025-07-04', 'Became Public Law No: 119-21.'], ['2025-07-03', 'Presented to President.'], ['2025-07-03', 'On motion that the House agree to the Senate amendment Agreed to by recorded vote: 218 - 214 (Roll no. 190).']], ['Passed, July 3', 'Became law, July 4']],
    ['2025-12-15', [['2025-12-29', 'Vetoed by President.'], ['2025-12-18', 'Presented to President.'], ['2025-12-16', 'Passed/agreed to in Senate: Passed Senate without amendment by Voice Vote.']], ['Vetoed by the President, December 29']],
    ['2026-12-14', [['2026-12-16', 'Motion to reconsider laid on the table Agreed to without objection.'], ['2026-12-16', 'On passage Passed without objection.']], ['Passed without objection, December 16']],
    ['2026-12-14', [['2026-12-16', 'On agreeing to the resolution Failed by recorded vote: 5 - 6 (Roll no. 1).']], ['Failed, December 16']],
    ['2026-12-14', [['2026-12-16', 'Pursuant to a rule, the bill is considered passed House.', '8000']], ['Passed, December 16']],
    ['2026-12-14', [['2026-12-16', 'On ordering the previous question Agreed to by voice vote.'], ['2026-12-16', 'On motion to recommit Failed by voice vote.'], ['2026-12-16', 'On agreeing to the Smith amendment (A001) Agreed to by voice vote.']], ['No recorded vote yet']],
    // Any other motion can name the vote on the bill, and can start or end like it.
    ['2026-12-21', [['2026-12-21', 'On ordering the previous question on the motion to agree to the Senate amendment Agreed to by the Yeas and Nays: 213 - 210 (Roll no. 380).']], ['No recorded vote yet']],
    ['2026-12-21', [['2026-12-21', 'On motion to table the motion to reconsider the vote on passage Agreed to by voice vote.'], ['2026-12-21', 'On motion to postpone the motion to suspend the rules and pass the bill Agreed to without objection.']], ['No recorded vote yet']],
    ['2026-12-21', [['2026-12-21', 'On agreeing to the resolution Not agreed to by voice vote.', '9000']], ['Failed by voice vote, December 21']],
    ['2026-12-21', [['2026-12-21', 'On agreeing to the resolution Not agreed to by Voice Vote.']], ['Failed by voice vote, December 21']],
    ['2026-12-21', [['2026-12-21', 'On motion to suspend the rules and pass the bill, as passed by the Senate, Failed by voice vote.']], ['Failed by voice vote, December 21']],
    ['2026-12-14', [['2026-12-16', 'Resolving differences -- House actions: On motion that the House suspend the rules and agree to the Senate amendment Failed.', '19500']], ['Failed, December 16']],
    ['2026-12-21', [['2026-12-21', 'Passed House: On motion to suspend the rules and pass the bill Agreed to by voice vote. (text: CR H8142)', '8000']], ['Passed by voice vote, December 21']],
  ])('says only what the steps since %s prove', (monday, steps, lines) => {
    expect(howFar(null, provenSteps(steps.map(([actionDate, text, actionCode]) => ({ actionDate, text, actionCode })), monday)).map((l) => l.text)).toEqual(lines)
  })
})
