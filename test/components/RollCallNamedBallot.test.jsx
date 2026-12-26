// Value: protects=the election of the Speaker as a reader sees it, and that the app and the server page say the same;
//   fails_when=the page offers Yes and No, draws a bar, or claims members did not vote when their names are not on record;
//   why_new=RollCallPage gained a ballot by name; seam=the page's embedded data (#__bw_page) and a stand-in database
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'
import { shell } from '../fixtures/pages.js'
import { ELECTED, NO_MAJORITY, OFFICIAL_WORD, QUESTION, UNREPAIRED, withoutColumn } from '../fixtures/speaker.js'

const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))
vi.mock('../../src/lib/supabase', () => ({ supabase: { from: (t) => db.from(t), auth: { getSession: async () => ({ data: { session: null } }) } } }))

import RollCallPage from '../../src/components/RollCallPage'
import { getRollCallPage } from '../../api/_lib/pages.js'
import { renderPage } from '../../api/_lib/renderPage.js'
import { fromPrerender, getRollCall } from '../../src/services/rollCall.js'

const ID = 'house-119-1-2'
const COUNTED = 'We counted the result from the votes by name.'
function seed(rows, word = OFFICIAL_WORD) {
  db.responses.roll_calls = { data: { id: ID, bill_id: null, question: QUESTION, description: null, voted_at: '2025-01-03', official_result: word } }
  db.responses.roll_call_stats = { data: { dem_yea: 0, dem_nay: 0, rep_yea: 0, rep_nay: 0, ind_yea: 0, ind_nay: 0 } }
  db.responses.votes = typeof rows === 'function' ? rows : { data: rows }
}
const open = () => render(
  <HelmetProvider><MemoryRouter initialEntries={['/vote/119/house/1/2']}><Routes><Route path="/vote/:congress/:chamber/:session/:roll" element={<RollCallPage />} /></Routes></MemoryRouter></HelmetProvider>,
)
const words = (root, selector) => [...root.querySelectorAll(selector)].map((n) => n.textContent.replace(/\s+/g, ' ').trim())
const names = (root) => words(root, '.rc-list li a')
// What the foot says before its links.
const foot = (root) => words(root, '.rc-colophon')[0].replace(/ ?Methodology.*$/, '').replace('Data from Congress.gov, the House Clerk, and the Senate.', '').trim()

beforeEach(() => db.reset())
afterEach(() => { cleanup(); document.getElementById('__bw_page')?.remove() })

describe('the election of the Speaker', () => {
  it('shows the count per person, who was elected, and a filter by person', async () => {
    seed(ELECTED)
    const { container } = open()
    await screen.findByRole('heading', { level: 1, name: /Election of the Speaker/ })
    expect(words(container, '.crowd-count')).toEqual(['4 Johnson (LA)', '2 Jeffries'])
    expect(words(container, '.crowd-who')).toEqual(['3 Republicans, 1 independent', '2 Democrats'])
    expect(words(container, '.rc-absent')).toEqual(['Emmer 1', '1 answered present, 1 did not vote'])
    expect(container.querySelector('.rc-result').className).toContain('rc-result-passed')
    expect(container.querySelector('.rc-tally-bar')).toBeNull()

    const filter = screen.getByRole('group', { name: 'Filter by vote' })
    expect(words(filter, 'button')).toEqual(['All', 'Johnson (LA)', 'Jeffries', 'Emmer', 'Present', 'Not voting'])
    expect(words(container, '.rc-list .rc-position')).toEqual(['Johnson (LA)', 'Jeffries', 'Johnson (LA)', 'Emmer', 'Johnson (LA)', 'Jeffries', 'Johnson (LA)', 'Present', 'Not voting'])
    const press = (name) => fireEvent.click(screen.getByRole('button', { name }))
    press('Emmer')
    expect(names(container)).toEqual(['Member 4'])
    expect(screen.getByRole('button', { name: 'Emmer' }).getAttribute('aria-pressed')).toBe('true')
    press('Jeffries')
    expect(names(container)).toEqual(['Member 2', 'Member 6'])
    press('Not voting')
    expect(names(container)).toEqual(['Member 9'])
  })

  it.each([
    ['a winner', ELECTED, COUNTED],
    ['no winner', NO_MAJORITY, COUNTED],
    ['no names on record', UNREPAIRED, ''],
  ])('says the same in the app and on the server page with %s', async (_name, rows, source) => {
    seed(rows)
    const html = renderPage(shell, await getRollCallPage(ID))
    const server = new DOMParser().parseFromString(html, 'text/html')
    document.body.appendChild(document.importNode(server.getElementById('__bw_page'), true))
    db.reset()
    const { container } = open()
    // Drawn from the page's own data: no database read.
    expect(db.tables()).not.toContain('votes')
    for (const selector of ['.rc-title', '.rc-kicker', '.crowd-count', '.crowd-who', '.rc-absent', '.rc-result', '.rc-note', '.rc-filter button', '.rc-list li a', '.rc-list .rc-position']) {
      expect(words(container, selector), selector).toEqual(words(server, selector))
    }
    for (const selector of ['.rc-count', '.rc-filter', '.rc-list', '.rc-result']) {
      expect(container.querySelector(selector)?.className, selector).toBe(server.querySelector(selector)?.className)
    }
    expect(container.querySelector('.rc-tally .rc-note, .rc-result')).not.toBeNull()
    expect([foot(container), foot(server)]).toEqual([source, source])
    expect(container.textContent + html).not.toContain(OFFICIAL_WORD)
  })

  it.each([['before the repair', UNREPAIRED], ['before the migration', withoutColumn(UNREPAIRED)]])('%s, says the names are not on record and links to them', async (_when, rows) => {
    seed(rows)
    const { container } = open()
    await screen.findByText('Members voted for a person by name. Those names are not in our record yet.')
    expect(screen.getByRole('link', { name: 'The official record lists who each member named.' }).getAttribute('href')).toBe('https://clerk.house.gov/Votes/20252')
    expect(container.textContent).not.toMatch(/not voting|did not vote|Tally not yet recorded/i)
    expect(container.querySelector('.rc-list, .rc-filter')).toBeNull()
  })

  // The page starts from the data in the server's HTML, or reads the database itself. Nothing may get lost on either way.
  it.each([
    ['with a winner', ELECTED, 'Johnson (LA) elected'],
    ['with no winner', NO_MAJORITY, 'No one elected'],
    ['before the repair', UNREPAIRED, null],
    ['before the migration', withoutColumn(UNREPAIRED), null],
  ])('is the same page data from the server and from the browser %s', async (_case, rows, result) => {
    seed(rows)
    const app = await getRollCall({ congress: 119, chamber: 'house', session: 1, roll: 2 })
    expect(app).toMatchObject({ tally: null, result, resultOfficial: false, ballot: { recorded: result !== null } })
    const embedded = JSON.parse(JSON.stringify(await getRollCallPage(ID)))
    expect(fromPrerender(embedded)).toEqual(app)
    if (!result) expect(app.votes.every((v) => v.position === null)).toBe(true)
    // A word that means "passed" on any other vote makes no election official.
    seed(rows, 'Passed')
    expect((await getRollCall({ congress: 119, chamber: 'house', session: 1, roll: 2 })).resultOfficial).toBe(false)
  })
})
