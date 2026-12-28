// Value: protects=what the API usage page counts; fails_when=requests beyond the first 1,000 are left out, a week is measured against the month's limit,
//   a day without a request is missing, or a failed read looks like "no requests"; why_new=the page had all four until December 27, 2026;
//   seam=a stand-in database that gives at most 1,000 rows, as Supabase does
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const db = vi.hoisted(() => ({ rows: [], limit: 10_000, broken: '', keys: [] }))
const user = vi.hoisted(() => ({ id: 'a' }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user, loading: false }) }))
vi.mock('../../src/lib/supabase', () => {
  const usage = () => {
    let [from, until, first, last, head] = ['', '9', 0, 999, false]
    const chain = {
      select: (_columns, options) => { head = Boolean(options?.head); return chain },
      in: () => chain, order: () => chain,
      gte: (_c, value) => { from = value; return chain },
      lt: (_c, value) => { until = value; return chain },
      range: (a, b) => { [first, last] = [a, b]; return chain },
      then: (done) => {
        if (db.broken === 'usage') return done({ data: null, count: null, error: { message: 'down' } })
        const found = db.rows.filter((row) => row.created_at >= from && row.created_at < until)
        return done(head ? { count: db.broken === 'count' ? null : found.length, error: null } : { data: found.slice(first, Math.min(last + 1, first + 1000)), error: null })
      },
    }
    return chain
  }
  const one = (table, data) => { const answer = () => (db.broken === table ? { data: null, error: { message: 'down' } } : { data: data(), error: null }); const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => answer(), then: (done) => done(answer()) }; return chain }
  return { supabase: { from: (table) => ({ api_usage: usage, organizations: () => one('organizations', () => ({ id: 'o', plan: 'free', monthly_limit: db.limit })), api_keys: () => one('api_keys', () => db.keys) })[table]() } }
})

import UsageDashboard from '../../src/components/UsageDashboard'

// Newest first, `count` on one day at noon.
const on = (day, count, change = {}) => Array.from({ length: count }, () => ({ endpoint: '/v1/members', status_code: 200, response_ms: 100, created_at: new Date(2026, 11, day, 12).toISOString(), ...change }))
const open = async () => {
  const { container } = render(<MemoryRouter><UsageDashboard /></MemoryRouter>)
  await waitFor(() => expect(screen.queryByText('Loading usage data...')).toBeNull())
  return container
}
const key = (id, used, since = new Date(Date.UTC(2026, 11, 1))) => ({ id, name: `Key ${id}`, active: true, monthly_count: used, last_reset_at: since.toISOString() })
const lead = (page) => page.querySelector('.usage-lead')?.textContent
const figures = (page) => [...page.querySelectorAll('.usage-stats > div')].map((each) => `${each.querySelector('dd').textContent} ${each.querySelector('dt').textContent}`)
const days = (page) => [...page.querySelectorAll('.usage-bar-item')].map((each) => `${each.querySelector('.usage-bar-label').textContent}: ${each.querySelector('.usage-bar-count').textContent}`)

beforeEach(() => { Object.assign(db, { rows: [], limit: 10_000, broken: '', keys: [key('k', 2300)] }); vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 20, 18) }) })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('the API usage page', () => {
  it('counts every request of the month, day by day', async () => {
    db.rows = [...on(20, 1500), ...on(3, 700, { endpoint: '/v1/bills', status_code: 500 }), ...on(1, 100)]
    const page = await open()
    expect(lead(page)).toBe('2,300 requests this month')
    expect(figures(page)).toEqual(['23% of the 10,000 requests a month used, 2,300 since the month began (UTC)', '700 requests answered with an error, 30% of them', '100 ms for an answer on average'])
    expect(days(page)).toHaveLength(20)
    expect(days(page).slice(0, 4)).toEqual(['Dec 1: 100', 'Dec 2: 0', 'Dec 3: 700', 'Dec 4: 0'])
    expect([...page.querySelectorAll('.usage-endpoint-row')].map((row) => row.textContent)).toEqual(['/v1/members1,600 requests, 70%', '/v1/bills700 requests, 30%'])
  })

  it('measures the month against the monthly limit, also while a week is on the page', async () => {
    db.rows = [...on(20, 200), ...on(2, 800)]
    const page = await open()
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'week' } })
    await waitFor(() => expect(lead(page)).toBe('200 requests in the last 7 days'))
    expect(figures(page)[0]).toBe('23% of the 10,000 requests a month used, 2,300 since the month began (UTC)')
    expect(days(page)).toHaveLength(7)
    expect(days(page).at(-1)).toBe('Sun 20: 200')
  })

  it('counts each day by itself when there are more requests than it reads, and says what the rest is about', async () => {
    db.rows = [...on(20, 9000), ...on(19, 3000)]
    const page = await open()
    expect(lead(page)).toBe('12,000 requests this month')
    expect(days(page).slice(-2)).toEqual(['Dec 19: 3,000', 'Dec 20: 9,000'])
    expect(figures(page).slice(1)).toEqual(['0 requests answered with an error, of the newest 10,000 requests', '100 ms for an answer on average, of the newest 10,000 requests'])
    expect(screen.getByRole('heading', { name: 'What Was Asked For, 10,000 Newest Requests' })).toBeInTheDocument()
  })

  it('says when there was none, and when it could not be read', async () => {
    expect(lead(await open())).toBe('0 requests this month')
    expect(screen.getByRole('heading', { name: 'No API Requests This Month' })).toBeInTheDocument()
    cleanup()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // An answer without the count, and a failed read of the account or of the keys is no "0 requests" either, and says nothing about the plan.
    db.rows = on(20, 1)
    for (const table of ['count', 'usage', 'organizations', 'api_keys']) {
      db.broken = table
      const page = await open()
      expect(screen.getByRole('alert')).toHaveTextContent('Your usage could not be read just now.')
      expect(lead(page)).toBeUndefined()
      expect(page.textContent).not.toMatch(/No plan|\b0 requests/)
      cleanup()
    }
  })

  // The API stops a key at its own limit, and begins again with the first of the month in UTC.
  it('measures each key against the limit as the API does, also in a week without a request', async () => {
    db.keys = [key('a', 6000), key('b', 6000), key('old', 9000, new Date(Date.UTC(2026, 10, 1))), { ...key('gone', 10_000), active: false }]
    const page = await open()
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: 'week' } })
    await waitFor(() => expect(lead(page)).toBe('0 requests in the last 7 days'))
    expect(figures(page)).toEqual([
      '60% of the 10,000 requests a month for “Key a” used, 6,000 since the month began (UTC)',
      '60% of the 10,000 requests a month for “Key b” used, 6,000 since the month began (UTC)',
      '0% of the 10,000 requests a month for “Key old” used, 0 since the month began (UTC)',
    ])
    expect(page.querySelector('.usage-subtitle')).toHaveTextContent('Free plan, up to 10,000 requests a month for each key')
  })

  // The API calls every key "Default" that somebody made without a name.
  it('tells two keys of one name apart', async () => {
    db.keys = [{ ...key('a', 200), name: 'Default', key_prefix: 'bw_free_12' }, { ...key('b', 6000), name: 'Default', key_prefix: 'bw_free_34' }, key('c', 0)]
    expect(figures(await open()).slice(0, 3).map((each) => /for (.*) used/.exec(each)[1])).toEqual(['“Default” (bw_free_12...)', '“Default” (bw_free_34...)', '“Key c”'])
  })

  it('leaves no moment between two days out', async () => {
    const last = new Date(2026, 11, 19, 23, 59, 59, 999).toISOString().replace('Z', '500Z')
    db.rows = [...on(20, 10_000), ...on(19, 1, { created_at: last })]
    const page = await open()
    expect([lead(page), ...days(page).slice(-2)]).toEqual(['10,001 requests this month', 'Dec 19: 1', 'Dec 20: 10,000'])
  })

  it('gives a month with long numbers a row for each day, and a day without a request no bar', async () => {
    db.rows = [...on(20, 99), ...on(3, 1)]
    let page = await open()
    expect(page.querySelector('.usage-bar-chart')).not.toHaveClass('is-rows')
    expect(page.querySelectorAll('.usage-bar-fill')).toHaveLength(2)
    cleanup()
    db.rows = on(20, 100)
    page = await open()
    expect(page.querySelector('.usage-bar-chart')).toHaveClass('is-rows')
  })
})
