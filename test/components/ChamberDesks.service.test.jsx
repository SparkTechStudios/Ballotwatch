import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The Senate's desks are loaded by hand from its floor plan. In December 2026
// that plan still sat Jon Husted and Alan Armstrong, who had left. The page,
// its services and the shared rule are real here; only the database is not.

const mocks = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/lib/supabase', () => ({ get supabase() { return mocks.db } }))
vi.mock('../../src/components/SEO', () => ({ default: () => null }))
vi.mock('../../src/services/congress', () => ({ getCongressRoster: async () => [] }))

import { onScreen } from '../helpers/window'
import ChamberPage from '../../src/components/ChamberPage'
import DeskLineagePanel from '../../src/components/DeskLineagePanel'

const term = (bioguide_id, term_start, term_end = null, source = 'congress_gov+congress_legislators') =>
  ({ bioguide_id, congress: 119, chamber: 'senate', state: 'OH', district: null, party: 'R', term_start, term_end, source })
const person = (id, name) => ({ id, name, party: 'Republican', state: 'OH', district: null })
const seat = (desk_id, bioguide_id) => ({ congress: 119, desk_id, bioguide_id, assigned_at: '2025-01-03', vacated_at: null })
const others = Array.from({ length: 60 }, (_, i) => ({ desk: i + 101, id: `X${String(i).padStart(6, '0')}` }))

let tables
let broken
beforeEach(() => {
  broken = null
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T15:00:00Z') })
  tables = {
    votes: [],
    congress_metadata: [{ congress: 119, fidelity_tier: 'partial' }],
    senate_desks: [1, 49, 51, ...others.map((o) => o.desk)].map((desk_id) => ({ desk_id, side: 'R', arc: 1, position: desk_id, famous_name: null })),
    senate_desk_assignments: [seat(1, 'C001035'), seat(49, 'A000383'), seat(51, 'H001104'), ...others.map((o) => seat(o.desk, o.id))],
    senate_desk_lineage: [{ desk_id: 49, occupant_name: 'Alan Armstrong', bioguide_id: 'A000383', year_start: 2026, year_end: null, party: 'R', state: 'OK' },
      { desk_id: 49, occupant_name: 'Pat Toomey', bioguide_id: 'T000461', year_start: 2011, year_end: 2023, party: 'R', state: 'PA' },
      { desk_id: 1, occupant_name: 'Susan Collins', bioguide_id: 'C001035', year_start: 1997, year_end: null, party: 'R', state: 'ME' }],
    politicians: [person('C001035', 'Susan Collins'), person('A000383', 'Alan Armstrong'), person('H001104', 'Jon Husted'), ...others.map((o) => person(o.id, 'Some Senator'))],
    member_congress_terms: [term('C001035', '2025-01-03'), term('A000383', '2026-03-24', '2026-11-30'), term('H001104', '2025-01-21', '2026-12-15'), ...others.map((o) => term(o.id, '2025-01-03'))],
  }
  mocks.db = createClient('https://example.supabase.co', 'test-key', {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(input)
        if (url.pathname.endsWith(`/${broken}`)) return Response.json({ message: 'no answer' }, { status: 500 })
        const rows = tables[url.pathname.split('/').at(-1)].filter((row) => [...url.searchParams].every(([column, rule]) => {
          const [, op, value] = /^(eq|in|is)\.\(?(.*?)\)?$/.exec(rule) || []
          return !op || !(column in row) || (op === 'is' ? row[column] === null : value.split(',').includes(String(row[column])))
        }))
        const one = /vnd\.pgrst\.object/.test(new Headers(init?.headers).get('accept') || '')
        return Response.json(one ? rows[0] ?? null : rows)
      },
    },
  })
})
afterEach(() => { cleanup(); vi.useRealTimers() })

const openDesk = async (id) => {
  render(
    <MemoryRouter initialEntries={[`/chamber/119/desk/${id}`]}>
      <Routes>
        <Route path="/chamber/:congress/desk/:deskId" element={<ChamberPage />} />
      </Routes>
    </MemoryRouter>,
  )
  // A busy machine needs more than the usual second for a chamber of desks.
  const patient = { timeout: 4000 }
  const drawer = await screen.findByRole('dialog', { name: `Desk ${id}` }, patient)
  await within(drawer).findByText('Through this desk', undefined, patient)
  await vi.waitFor(() => expect(drawer).not.toHaveTextContent('Loading history'), patient)
  return drawer
}

describe('a Senate desk', () => {
  it('says nothing about its past before that has been read', () => {
    // The first picture of the drawer, drawn before anything is asked for.
    const first = renderToStaticMarkup(<DeskLineagePanel desk={{ desk_id: 1, serving: true }} politician={null} congress={119} />)
    expect(first).toContain('Loading history')
    expect(first).not.toContain('No prior occupants')
  })

  it('says that we have no history, not that there was nobody before', async () => {
    // Only three desks have a history on file. The others had occupants too.
    tables.senate_desk_lineage = []
    const drawer = await openDesk(1)
    expect(drawer).toHaveTextContent('No history available here.')
    expect(drawer).not.toHaveTextContent(/no prior occupants|begins with/i)
  })

  it('offers to try again when the history could not be read', async () => {
    broken = 'senate_desk_lineage'
    const drawer = await openDesk(1)
    expect(drawer).not.toHaveTextContent(/no prior occupants|no history/i)
    broken = null
    fireEvent.click(within(drawer).getByRole('button', { name: 'Try again' }))
    expect(await within(drawer).findByText('1997–present', undefined, { timeout: 4000 })).toBeInTheDocument()
  })

  it('opens above the shutdown banner, so its close button can be pressed', () => {
    const style = document.createElement('style')
    style.textContent = ['ShutdownBanner', 'Chamber'].map((name) => readFileSync(`src/styles/${name}.css`, 'utf8')).join('\n')
    document.head.append(style)
    try {
      const { container } = render(<><div className="shutdown-banner" /><DeskLineagePanel desk={{ desk_id: 1 }} politician={null} congress={119} /></>)
      const layer = (selector) => Number(getComputedStyle(container.querySelector(selector)).zIndex)
      expect(layer('.shutdown-banner')).toBeGreaterThan(0)
      expect(layer('.chamber-drawer-backdrop')).toBeGreaterThan(layer('.shutdown-banner'))
      expect(layer('.chamber-drawer')).toBeGreaterThan(layer('.chamber-drawer-backdrop'))
    } finally {
      style.remove()
    }
  })

  it('keeps the keyboard inside the panel until it closes', async () => {
    const behind = render(<div className="shutdown-banner"><a href="/shutdown">Details</a></div>).container
    const drawer = await openDesk(1)
    const reached = () => [...document.querySelectorAll('a[href], button, input, select, [tabindex="0"]')].filter(onScreen)
    expect(reached()).toEqual([within(drawer).getByRole('button', { name: 'Close desk history' })])
    // A press beside the panel still closes it, and gives the page back.
    const backdrop = document.querySelector('.chamber-drawer-backdrop')
    expect(onScreen(backdrop)).toBe(true)
    fireEvent.click(backdrop)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(reached()).toContain(behind.querySelector('a'))
  })

  it('shows the senator who sits there now', async () => {
    const drawer = await openDesk(1)
    expect(drawer).toHaveTextContent('Current senatorSusan Collins')
    expect(drawer).toHaveTextContent('1997–present')
    expect(screen.getByText(/the senator who currently holds it/)).toBeInTheDocument()
  })

  it('shows nobody who left, and ends their time there', async () => {
    const husted = await openDesk(51)
    expect(husted).not.toHaveTextContent('Husted')
    expect(husted).not.toHaveTextContent(/current/i)
    expect(document.body).not.toHaveTextContent('Husted')
    expect(screen.getByRole('button', { name: /^Desk 51, no senator on record/ })).toBeInTheDocument()
    cleanup()
    const armstrong = await openDesk(49)
    expect(armstrong).not.toHaveTextContent(/current|present/i)
    expect(armstrong).toHaveTextContent('Alan Armstrong2026R-OK')
    expect(armstrong).toHaveTextContent('Pat Toomey2011–2023')
  })

  it('belongs to the 119th Congress once that is over', async () => {
    vi.setSystemTime(new Date('2027-01-03T17:30:00Z'))
    const drawer = await openDesk(1)
    expect(drawer).toHaveTextContent('Senator in the 119th CongressSusan Collins')
    expect(drawer).not.toHaveTextContent(/current|present/i)
    expect(screen.getByText(/the senator who held it/)).toBeInTheDocument()
    cleanup()
    // Who sat there at the end of that Congress, or last.
    expect(await openDesk(51)).toHaveTextContent('Senator in the 119th CongressJon Husted')
  })

  it('claims nothing while nobody has checked the dates', async () => {
    tables.member_congress_terms = tables.member_congress_terms.map((t) => ({ ...t, term_end: null, source: 'congress_gov' }))
    const drawer = await openDesk(1)
    expect(drawer).toHaveTextContent('Senator in the 119th CongressSusan Collins')
    expect(drawer).toHaveTextContent('Susan Collinsfrom 1997')
    expect(drawer).not.toHaveTextContent(/current|present/i)
    expect(screen.getByText(/the senator who held it/)).toBeInTheDocument()
  })
})
