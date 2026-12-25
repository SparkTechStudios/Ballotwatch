import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'

const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))

import { getBillPage, getHomeVotes, getRecordPage, getRollCallPage } from '../../api/_lib/pages.js'
import { renderPage } from '../../api/_lib/renderPage.js'
import { renderMarkdown } from '../../api/_lib/markdown.js'
import { homeMarkdown, renderHomeBody } from '../../api/_lib/renderHome.js'
import { renderThisWeekBody, thisWeekMarkdown } from '../../api/_lib/renderInfo.js'
import { rollCallRow } from '../../etl/exportOpenData.ts'
import { shell } from '../fixtures/pages.js'

// Real votes of the 119th Congress, with the counts BallotWatch stores.
const HEGSETH = { id: 'senate-119-1-15', bill_id: null, question: 'On the Nomination', description: 'Confirmation: Peter Hegseth, of Tennessee, to be Secretary of Defense', voted_at: '2025-01-24', official_result: 'Confirmed' }
const HR1 = { id: 'senate-119-1-372', bill_id: '119-hr-1', question: 'On Passage of the Bill', description: 'H.R. 1, as Amended; A bill to provide for reconciliation pursuant to title II of H. Con. Res. 14.', voted_at: '2025-07-01', official_result: 'Passed' }
const HR5371 = { id: 'senate-119-1-535', bill_id: '119-hr-5371', question: 'On Passage of the Bill', description: 'Upon Reconsideration, H.R. 5371; A bill making continuing appropriations.', voted_at: '2025-10-01', official_result: 'Rejected' }
// The import has not read this one's official result yet.
const NEW_TIE = { id: 'senate-119-2-4999', bill_id: '119-hr-1', question: 'On Passage of the Bill', description: 'H.R. 1; A bill.', voted_at: '2026-12-22', official_result: null }
const OFFICIAL_TIE = 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_04999.htm'
const split = (id, yea, nay) => ({ roll_call_id: id, rep_yea: yea, dem_nay: nay })
const BROKE = 'The Vice President broke the tie.'
const OPEN = 'The official record says whether the Vice President broke the tie.'

beforeEach(() => { db.reset() })

async function votePage(row, yea, nay) {
  db.responses.roll_calls = { data: row }
  db.responses.roll_call_stats = { data: split(row.id, yea, nay) }
  const rc = await getRollCallPage(row.id)
  return { rc, html: renderPage(shell, rc), md: renderMarkdown(rc) }
}

describe('the vote page', () => {
  it.each([[HEGSETH, 'Confirmed'], [HR1, 'Passed']])('gives the official result of a 50-50 vote and says who broke the tie', async (row, result) => {
    const { rc, html, md } = await votePage(row, 50, 50)
    expect(rc).toMatchObject({ result, resultKind: 'passed', tally: { yea: 50, nay: 50 } })
    expect(html).toContain(`<p class="rc-result rc-result-passed">${result}</p><p class="rc-tie">${BROKE}</p>`)
    expect(html).toContain('The result is the one in the Senate’s official record.')
    expect(html).not.toContain('Failed on a tie')
    expect(md).toContain(`- Result (from the official record): ${result}. ${BROKE}`)
  })

  it('says a bill failed when it needed 60 and got 55', async () => {
    const { rc, html, md } = await votePage(HR5371, 55, 45)
    expect(rc).toMatchObject({ result: 'Failed', resultKind: 'failed' })
    expect(html).toContain('<p class="rc-result rc-result-failed">Failed</p>')
    expect(html).not.toContain('rc-tie')
    expect(md).toContain('- Result (from the official record): Failed\n')
  })

  it('links the official record under a tie we cannot settle', async () => {
    const { rc, html, md } = await votePage(NEW_TIE, 50, 50)
    expect(rc).toMatchObject({ result: 'Tied', resultKind: null })
    expect(html).toContain(`<p class="rc-result rc-result-">Tied</p><p class="rc-tie"><a href="${OFFICIAL_TIE}" target="_blank" rel="noopener noreferrer">${OPEN}</a></p>`)
    expect(md).toContain(`- Result (only what the tally proves): Tied. ${OPEN}\n`)
    expect(md).toContain(`- Official record: ${OFFICIAL_TIE}`)
  })

  it('gives only the count of a new 55-45 vote', async () => {
    const { rc, html, md } = await votePage({ ...HR5371, id: 'senate-119-2-4998', official_result: null }, 55, 45)
    expect(rc).toMatchObject({ result: null, tally: { yea: 55, nay: 45 } })
    expect(html).not.toContain('rc-result')
    expect(html).toContain('We have not read the official result of this vote yet')
    expect(md).not.toContain('Result')
  })
})

it('the bill page lists the official results, and links the record of an open tie', async () => {
  db.responses.bills = { data: { id: '119-hr-1', title: 'One Big Beautiful Bill Act' } }
  const amendment = { id: 'senate-119-1-370', question: null, description: 'Graham Amdt. No. 2848; To improve the bill.', voted_at: '2025-07-01', official_result: 'Agreed to' }
  db.responses.roll_calls = { data: [NEW_TIE, HR1, amendment] }
  db.responses.roll_call_stats = { data: [NEW_TIE, HR1, amendment].map((r) => split(r.id, 50, 50)) }
  const b = await getBillPage('119-hr-1')
  expect(b.rollCalls.map((r) => [r.result, r.resultKind])).toEqual([['Tied', null], ['Passed', 'passed'], ['Amendment agreed to', 'passed']])
  const html = renderPage(shell, b)
  expect(html).toContain(`<span class="bill-tally-result ">Tied</span> <a href="${OFFICIAL_TIE}" target="_blank" rel="noopener noreferrer">Official record</a>`)
  expect(html.match(/>Official record</g)).toHaveLength(1)
  const md = renderMarkdown(b)
  expect(md).toContain(`| 50-50 | Tied ([official record](${OFFICIAL_TIE})) |`)
  expect(md).toContain('| 50-50 | Passed |')
})

it('the 60-second record gives the official results', async () => {
  db.responses.politicians = { data: { id: 'M001242', name: 'Bernie Moreno', chamber: 'senate', state: 'OH', party: 'Republican' } }
  db.responses.votes = { data: [HR5371, HR1, HEGSETH].map((r) => ({ roll_call_id: r.id, position: 'Yea', voted_at: r.voted_at })), count: 3 }
  db.responses.roll_calls = { data: [HR5371, HR1, HEGSETH] }
  db.responses.roll_call_stats = { data: [split(HR5371.id, 55, 45), split(HR1.id, 50, 50), split(HEGSETH.id, 50, 50)] }
  const r = await getRecordPage('M001242')
  expect(r.recentVotes.map((v) => [v.result, v.resultKind])).toEqual([['Failed', 'failed'], ['Passed', 'passed'], ['Confirmed', 'passed']])
  const sources = 'Results are the ones in the official records of the House and the Senate.'
  expect(renderPage(shell, r)).toContain(sources)
  expect(renderMarkdown(r)).toContain(sources)
})

it('the home page and This Week give the official results, and link the record of an open tie', async () => {
  db.responses.roll_calls = { data: [NEW_TIE, HEGSETH] }
  db.responses.roll_call_stats = { data: [NEW_TIE, HEGSETH].map((r) => split(r.id, 50, 50)) }
  db.responses.bills = { data: [] }
  const votes = await getHomeVotes()
  expect(votes.recent.map((v) => [v.result, v.resultKind])).toEqual([['Tied', null], ['Confirmed', 'passed']])
  const link = `50 yes, 50 no · Tied · <a href="${OFFICIAL_TIE}" rel="noopener noreferrer">Official record</a>`
  const home = renderHomeBody({ votes })
  expect(home).toContain(`<p class="home-vote-tally">${link}</p>`)
  expect(home).toContain(`${link}</li>`)
  expect(home).toContain('50 yes, 50 no · Confirmed</li>')
  expect(renderThisWeekBody({ votes })).toContain(`${link}</p></li>`)
  const cell = `| 50-50 | Tied ([official record](${OFFICIAL_TIE})) |`
  const md = homeMarkdown({ votes })
  expect(md).toContain(`- Result (only what the tally proves): Tied ([official record](${OFFICIAL_TIE}))`)
  expect(md).toContain(cell)
  expect(md).toContain('| 50-50 | Confirmed |')
  expect(thisWeekMarkdown({ votes })).toContain(cell)
})

it('the open data export gives the official results', () => {
  const result = (row, yea, nay) => rollCallRow(row.id, row, { rep_yea: yea, dem_nay: nay }).result
  expect(result(HEGSETH, 50, 50)).toBe('Confirmed')
  expect(result(HR1, 50, 50)).toBe('Passed')
  expect(result(HR5371, 55, 45)).toBe('Failed')
  expect(result(NEW_TIE, 50, 50)).toBe('Tied')
  expect(result(NEW_TIE, 55, 45)).toBeNull()
})
