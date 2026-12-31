import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'
import { shell } from '../fixtures/pages.js'

// A bill's sponsor is stored as Congress.gov writes them, "Sen. Cruz, Ted [R-TX]". The link has to be the
// member's own address, not one that only gets there through a redirect.
const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))

import { getBillPage, getHomeVotes } from '../../api/_lib/pages.js'
import { getBill } from '../../api/_lib/mcpTools.js'
import { billMarkdown } from '../../api/_lib/markdown.js'
import { homeMarkdown, renderHomeBody } from '../../api/_lib/renderHome.js'
import { renderPage } from '../../api/_lib/renderPage.js'
import { canonicalRedirect } from '../../api/prerender.js'
import { _resetEtlMetaCache } from '../../api/_lib/etlMeta.js'

const CRUZ = { id: 'C001098', written: 'Sen. Cruz, Ted [R-TX]', name: 'Ted Cruz', path: '/politician/C001098-ted-cruz' }
const MURPHY = { id: 'M001210', written: 'Rep. Murphy, Gregory F. [R-NC-3]', name: 'Gregory Murphy', path: '/politician/M001210-gregory-murphy' }
// The members' list has another first name than the bills.
const SANDERS = { id: 'S000033', written: 'Sen. Sanders, Bernard [I-VT]', name: 'Bernie Sanders', path: '/politician/S000033-bernie-sanders' }

function seed(who, politicians = { data: { name: who.name } }) {
  const bill = { id: '119-s-4668', title: 'A Real Act', introduced_at: '2026-06-02', sponsor_bioguide_id: who.id, sponsor_name: who.written, sponsor_party: 'R', sponsor_state: 'TX' }
  db.responses.bills = ({ ops }) => ({ data: ops.some(([op]) => op === 'in') ? [bill] : bill })
  db.responses.politicians = politicians
  db.responses.roll_calls = { data: [{ id: 'senate-119-2-274', bill_id: bill.id, question: 'On Passage of the Bill', voted_at: '2026-11-20' }] }
  db.responses.roll_call_stats = { data: [{ roll_call_id: 'senate-119-2-274', dem_yea: 1, dem_nay: 40, rep_yea: 48, rep_nay: 1, ind_yea: 0, ind_nay: 0 }] }
}
const memberLinks = (text) => [...new Set(text.match(/\/politician\/[^"')\s]+/g))]
const opensWithoutRedirect = (path, who) =>
  canonicalRedirect({ kind: 'member', segment: path.split('/')[2] }, { id: who.id, name: who.name }) === null

beforeEach(() => { db.reset(); _resetEtlMetaCache() })

describe('the link to the sponsor of a bill', () => {
  it.each([CRUZ, MURPHY, SANDERS])('goes straight to $name', async (who) => {
    seed(who)
    const bill = await getBillPage('119-s-4668')
    const votes = await getHomeVotes()
    const page = renderPage(shell, bill)
    const home = renderHomeBody({ votes })
    for (const text of [page, billMarkdown(bill), home, homeMarkdown({ votes })]) expect(memberLinks(text)).toEqual([who.path])
    expect(opensWithoutRedirect(who.path, who)).toBe(true)
    // What people read stays as Congress writes it.
    expect(page).toContain(`href="${who.path}">${who.written}</a>`)
    expect(home).toContain(`href="${who.path}">${who.written}</a>`)
    expect(db.ops('politicians', 'eq')).toEqual([['eq', 'id', who.id], ['eq', 'id', who.id]])
    expect((await getBill({ id: '119-s-4668' })).sponsor)
      .toEqual({ id: who.id, name: who.written, party: 'R', state: 'TX', canonical: `https://www.ballotwatch.io${who.path}` })
  })

  it.each([['cannot be read', { data: null, error: { message: 'down' } }], ['has no such member', { data: null }]])(
    'uses the name on the bill when the list of members %s', async (_, politicians) => {
      seed(CRUZ, politicians)
      expect(memberLinks(renderPage(shell, await getBillPage('119-s-4668')))).toEqual([CRUZ.path])
      expect(memberLinks(renderHomeBody({ votes: await getHomeVotes() }))).toEqual([CRUZ.path])
    })

  it('is the bare id when no name is known', async () => {
    seed({ ...CRUZ, written: null }, { data: null })
    expect(renderPage(shell, await getBillPage('119-s-4668'))).toContain('href="/politician/C001098"')
  })
})
