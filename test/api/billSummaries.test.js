import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'
import { shell } from '../fixtures/pages.js'

// Until December 2026 the API and the bill page gave out summaries that AI had
// guessed from a bill's title (the column `bills.summary`). Every place that
// says what a bill does is asked here about the same bills, once with the old
// guesses still in the table and once without. The answers must be the same.
// The mock returns whole rows, so a guess that is passed on shows up.
const db = makeSupabaseMock()
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t) => db.from(t) }) }))

import billsHandler from '../../api/v1/bills.js'
import billHandler from '../../api/v1/bills/[id].js'
import searchHandler from '../../api/v1/search.js'
import votesHandler from '../../api/v1/votes.js'
import rollCallHandler from '../../api/v1/votes/[rollCallId].js'
import memberVotesHandler from '../../api/v1/members/[bioguideId]/votes.js'
import shareHandler from '../../api/share.js'
import { renderCard } from '../../api/og.js'
import { fetchCardData } from '../../api/_lib/billCard.js'
import { getBillPage } from '../../api/_lib/pages.js'
import { renderPage } from '../../api/_lib/renderPage.js'
import { renderMarkdown } from '../../api/_lib/markdown.js'
import { getBill, explainBill, fetchDocument } from '../../api/_lib/mcpTools.js'
import { _resetMemory } from '../../api/_lib/rateLimit.js'

const GUESS = 'This bill aims to improve something, going by its title.'
const OLD_EXPLANATION = 'This bill is likely about something.'
const says = (n) => `This bill would do what section ${n} of its text says.`

const bill = (n, more = {}) => ({
  id: `119-hr-${n}`, title: `Example Act ${n}`, crs_summary: null, policy_area: null, introduced_at: `2026-01-0${n}`,
  source_url: `https://www.congress.gov/bill/119th-congress/house-bill/${n}`, ...more,
})
const explained = (n, more = {}) => ({
  bill_key: `119-hr-${n}`, model: 'gpt-5.4-mini', prompt_version: 3, bill_title: `Example Act ${n}`,
  explanation: says(n), paragraphs: [says(n), 'A second paragraph.'], key_points: ['A point'],
  source_kind: 'bill-text', source_label: 'Introduced in House', source_date: '2026-01-20', source_url: `https://www.congress.gov/119/bills/hr${n}.htm`, ...more,
})
const BILLS = [
  bill(1, { crs_summary: 'What the official summary says.' }),
  bill(2),
  bill(3),
  bill(4),                                   // no explanation yet
  bill(5, { title: 'Example Act 5 of 2026' }), // renamed since it was explained
  bill(6),                                   // only an old explanation, written from the title
  bill(7),                                   // an explanation that names no source
  bill(8),                                   // explained from the official summary: its text is not out yet
  bill(9),                                   // a guess, stored next to the real ones
]
// Every bill whose page explains it: 1 to 3 from the text, 8 from the official summary.
const EXPLAINED = ['119-hr-1', '119-hr-2', '119-hr-3', '119-hr-8']
const EXPLANATIONS = [
  explained(1),
  explained(2),
  explained(3, { source_kind: 'bill-text-partial' }),
  explained(5),
  explained(6, { model: 'gpt-4o-mini', prompt_version: 2, explanation: OLD_EXPLANATION, paragraphs: [OLD_EXPLANATION], source_kind: null }),
  explained(7, { source_kind: null, explanation: OLD_EXPLANATION, paragraphs: [OLD_EXPLANATION] }),
  explained(8, { source_kind: 'crs-summary', source_label: 'Congressional Research Service summary', source_date: null, source_url: null }),
  explained(9, { source_kind: 'title', explanation: OLD_EXPLANATION, paragraphs: [OLD_EXPLANATION] }),
]
const NONE = { summary: null, summary_source: null }
const EXPECTED = {
  '119-hr-1': { summary: 'What the official summary says.', summary_source: 'crs' },
  '119-hr-2': { summary: says(2), summary_source: 'ai-bill-text' },
  '119-hr-3': { summary: says(3), summary_source: 'ai-bill-text-partial' },
  '119-hr-4': NONE, '119-hr-5': NONE, '119-hr-6': NONE, '119-hr-7': NONE, '119-hr-8': NONE, '119-hr-9': NONE,
}
const IDS = Object.keys(EXPECTED)

const answer = () => {
  const h = new Map()
  return { statusCode: 0, body: '', headers: h, setHeader: (k, v) => h.set(k.toLowerCase(), v), getHeader: (k) => h.get(k.toLowerCase()), end(b) { this.body = b || '' } }
}
async function get(handler, url) {
  const res = answer()
  await handler({ method: 'GET', url, headers: { 'x-real-ip': '203.0.113.9' } }, res)
  expect(res.body).not.toContain(GUESS)
  expect(res.body).not.toContain(OLD_EXPLANATION)
  return { status: res.statusCode, body: JSON.parse(res.body) }
}
const said = (bills) => Object.fromEntries(bills.map((b) => [b.id, { summary: b.summary, summary_source: b.summary_source }]))
const reads = (table) => db.calls.filter((c) => c.table === table)

function fill(guess) {
  _resetMemory()
  db.reset()
  const bills = BILLS.map((b) => ({ ...b, summary: guess }))
  const roll = (n) => `house-119-2-${n}`
  db.responses.bills = tableOf(bills)
  db.responses.bill_explanations = tableOf(EXPLANATIONS)
  db.responses.politicians = tableOf([{ id: 'A000055', name: 'Robert Aderholt' }])
  // Odd bills are named by the vote itself, even ones only by its roll call.
  const vote = (b, i) => ({ id: i + 1, politician_id: 'A000055', position: 'Yea', voted_at: '2026-12-03', roll_call_id: roll(i + 1), source_url: null, politicians: { id: 'A000055' }, ...(i % 2 ? { bill_id: null, bills: null } : { bill_id: b.id, bills: b }) })
  db.responses.votes = tableOf(bills.map(vote))
  db.responses.roll_calls = tableOf(bills.map((b, i) => ({ id: roll(i + 1), bill_id: b.id, bills: b, question: 'On Passage', voted_at: '2026-12-03' })))
  db.responses.recent_votes_with_details = tableOf([
    ...bills.map((b, i) => ({ id: i + 1, position: 'Yea', voted_at: '2026-12-03', roll_call_id: roll(i + 1), bill_id: b.id, bill_title: b.title, bill_summary: guess })),
    { id: 99, position: 'Yea', voted_at: '2026-12-02', roll_call_id: 'senate-119-2-600', bill_id: null, bill_title: null, bill_summary: null },
  ])
}
const BOTH = [['while the old guesses are still in the table', GUESS], ['once the old guesses are deleted', null]]

describe.each(BOTH)('what a bill does, %s', (_, guess) => {
  beforeEach(() => fill(guess))

  it('GET /api/v1/bills says it for the whole page with one more read', async () => {
    const { status, body } = await get(billsHandler, '/api/v1/bills?limit=100')
    expect(status).toBe(200)
    expect(said(body.data)).toEqual(EXPECTED)
    expect(body.data.map((b) => b.id)).toEqual([...IDS].reverse()) // newest first, as before
    expect(reads('bill_explanations')).toHaveLength(1)
    expect(db.ops('bill_explanations', 'select')).toEqual([['select', 'bill_key, bill_title, explanation, source_kind']])
    expect(db.ops('bill_explanations', 'in')[0][2]).not.toContain('119-hr-1') // the official summary needs no read
  })

  it('GET /api/v1/bills/:id', async () => {
    for (const id of IDS) {
      const { status, body } = await get(billHandler, `/api/v1/bills/${id}`)
      expect(status).toBe(200)
      expect(body.data).toMatchObject({ id, ...EXPECTED[id], articles: [] })
    }
  })

  it('GET /api/v1/search', async () => {
    const { status, body } = await get(searchHandler, '/api/v1/search?q=Example&type=bills&limit=50')
    expect(status).toBe(200)
    expect(said(body.data.bills)).toEqual(EXPECTED)
    expect(reads('bill_explanations')).toHaveLength(1)
  })

  it('GET /api/v1/votes', async () => {
    const { status, body } = await get(votesHandler, '/api/v1/votes?limit=100')
    expect(status).toBe(200)
    for (const row of body.data.filter((r) => r.bill_id)) {
      const { summary, summary_source } = EXPECTED[row.bill_id]
      expect(row).toMatchObject({ bill_summary: summary, bill_summary_source: summary_source })
    }
    expect(body.data.find((r) => r.id === 99)).toMatchObject({ bill_id: null, bill_summary: null, bill_summary_source: null })
    expect(reads('bill_explanations')).toHaveLength(1)
    expect(reads('bills')).toHaveLength(1)
  })

  it('GET /api/v1/votes/:rollCallId', async () => {
    for (const [i, id] of IDS.entries()) {
      const { status, body } = await get(rollCallHandler, `/api/v1/votes/house-119-2-${i + 1}`)
      expect(status).toBe(200)
      expect(body.data.bill).toMatchObject({ id, ...EXPECTED[id] })
    }
  })

  it('GET /api/v1/members/:bioguideId/votes', async () => {
    const { status, body } = await get(memberVotesHandler, '/api/v1/members/A000055/votes?limit=100')
    expect(status).toBe(200)
    expect(body.data.map((v) => v.bill_id)).toEqual(IDS)
    expect(said(body.data.map((v) => v.bill))).toEqual(EXPECTED)
    expect(reads('bill_explanations')).toHaveLength(1)
  })

  it('the bill page, as HTML and as Markdown', async () => {
    for (const id of IDS) {
      const page = await getBillPage(id)
      const html = renderPage(shell, page)
      const markdown = renderMarkdown(page)
      const [law] = html.match(/(?<=data-bw-ssr="[^"]*">).*?(?=<\/script>)/g).map((json) => JSON.parse(json))
      for (const text of [html, markdown]) {
        expect(text).not.toContain(GUESS)
        expect(text).not.toContain(OLD_EXPLANATION)
        expect(text.includes('Official CRS summary')).toBe(id === '119-hr-1')
        // An explanation is headed as one, and says who wrote it from what.
        expect(/written by ai from the/i.test(text.replace(/Plain-English explanations are written by AI from the/, ''))).toBe(EXPLAINED.includes(id))
        expect(text.includes('Written by AI from the official Congressional Research Service summary')).toBe(id === '119-hr-8')
      }
      const abstract = {
        '119-hr-1': 'What the official summary says.',
        '119-hr-2': `${says(2)} Written by AI from the bill’s official text (Introduced in House, Jan 20, 2026). Nothing is guessed from the title.`,
        '119-hr-3': `${says(3)} Written by AI from the outline and opening of the bill’s official text (Introduced in House, Jan 20, 2026). Nothing is guessed from the title.`,
      }[id]
      expect(law).toMatchObject({ '@type': 'Legislation', name: page.title })
      expect(law.abstract).toBe(abstract)
    }
  })

  it('a bill page may be indexed for an explanation from the text, never for a guess', async () => {
    db.responses.roll_calls = { data: [] } // nobody voted on these bills
    const indexable = {}
    for (const id of IDS) indexable[id] = (await getBillPage(id)).indexable
    // 5 was explained under its earlier title: that text is not shown, so it does not count.
    expect(Object.keys(indexable).filter((id) => indexable[id])).toEqual(['119-hr-1', '119-hr-2', '119-hr-3'])
  })

  it('the share image, the share page and the description of the bill page, which name AI as the author', async () => {
    for (const id of IDS) {
      const image = JSON.stringify(renderCard({}, { ...(await fetchCardData(id)), tally: null }))
      const res = { status: () => res, setHeader: () => res, send(html) { this.page = html } }
      await shareHandler({ headers: {}, query: { bill: id } }, res)
      const { summary, summary_source: source } = EXPECTED[id]
      const description = (html) => /<meta name="description" content="([^"]*)"/.exec(html)[1]
      for (const text of [description(res.page), description(renderPage(shell, await getBillPage(id)))]) {
        if (summary) expect(text).toBe(source === 'crs' ? summary : `${summary} (Written by AI from the bill’s text.)`)
        else expect(text).toContain(BILLS.find((b) => b.id === id).title)
      }
      for (const text of [image, res.page]) {
        expect(text).toContain(BILLS.find((b) => b.id === id).title)
        if (summary) expect(text).toContain(summary)
        expect(text.includes('Written by AI from the bill’s official text')).toBe(Boolean(source?.startsWith('ai-')))
        expect(text).not.toContain(GUESS)
        expect(text).not.toContain(OLD_EXPLANATION)
      }
    }
  })

  it('MCP get_bill, explain_bill and fetch', async () => {
    for (const id of IDS) {
      const official = id === '119-hr-1' ? 'What the official summary says.' : null
      const plain = EXPLAINED.includes(id) ? says(id.split('-')[2]) : null
      const answers = [await getBill({ id }), await explainBill({ id }), await fetchDocument({ id: `bill:${id}` })]
      expect(answers[0].official_summary).toBe(official)
      expect(answers[1]).toMatchObject({ official_summary: official, plain_english: plain ? { summary: plain } : null })
      expect(answers[1].explained_from?.note.includes('Congressional Research Service summary') ?? false).toBe(id === '119-hr-8')
      expect(answers[2].text.includes('## In plain English')).toBe(Boolean(plain))
      expect(JSON.stringify(answers)).not.toContain(GUESS)
      expect(JSON.stringify(answers)).not.toContain(OLD_EXPLANATION)
    }
  })
})

describe('when the explanations cannot be read', () => {
  const failed = { data: null, error: { message: 'boom' } }
  beforeEach(() => { fill(null); db.responses.bill_explanations = failed })

  it.each([
    ['bills', billsHandler, '/api/v1/bills'],
    ['one bill', billHandler, '/api/v1/bills/119-hr-2'],
    ['search', searchHandler, '/api/v1/search?q=Example&type=bills'],
    ['votes', votesHandler, '/api/v1/votes'],
    ['one roll call', rollCallHandler, '/api/v1/votes/house-119-2-2'],
    ['the votes of a member', memberVotesHandler, '/api/v1/members/A000055/votes'],
  ])('the API answers 500 for %s rather than say that there is no summary', async (_, handler, url) => {
    const { status, body } = await get(handler, url)
    expect(status).toBe(500)
    expect(body.error.code).toMatch(/_ERROR$/)
  })

  it('the API says that a bill does not exist only when it was looked for', async () => {
    fill(null)
    expect(await get(billHandler, '/api/v1/bills/119-hr-99999')).toMatchObject({ status: 404, body: { error: { code: 'NOT_FOUND' } } })
    db.responses.bills = failed
    expect(await get(billHandler, '/api/v1/bills/119-hr-2')).toMatchObject({ status: 500, body: { error: { code: 'QUERY_ERROR' } } })
  })

  it('a share page is not kept that says a bill has no summary, or does not exist', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const table of ['bills', 'votes', 'bill_explanations']) {
      fill(null)
      db.responses[table] = failed
      const res = { headers: {}, status(code) { this.code = code; return this }, setHeader(k, v) { this.headers[k] = v; return this }, send(text) { this.text = text } }
      await shareHandler({ headers: {}, query: { bill: '119-hr-2' } }, res)
      expect([res.code, res.headers['Cache-Control'], res.text]).toEqual([503, 'no-store', 'This page could not be loaded just now. Please try again.'])
      await expect(fetchCardData('119-hr-2')).rejects.toThrow(table)
    }
    quiet.mockRestore()
  })

  it('a search without its bills or its members fails rather than find nothing', async () => {
    for (const [table, type] of [['bills', 'bills'], ['politicians', 'members']]) {
      fill(null)
      db.responses[table] = failed
      expect((await get(searchHandler, `/api/v1/search?q=Example&type=${type}`)).status).toBe(500)
    }
  })

  it('one bill in the API fails rather than show none of its news', async () => {
    fill(null)
    db.responses.bill_articles = failed
    expect((await get(billHandler, '/api/v1/bills/119-hr-2')).status).toBe(500)
  })

  it('the bill page fails rather than leave the index, and so it does without its bill, votes or tallies', async () => {
    await expect(getBillPage('119-hr-2')).rejects.toThrow('bill_explanations')
    for (const table of ['bills', 'roll_calls', 'roll_call_stats']) {
      fill(null)
      db.responses[table] = failed
      await expect(getBillPage('119-hr-2')).rejects.toThrow(table)
    }
  })
})
