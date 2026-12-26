// @vitest-environment node
// Which bills the nightly step explains, and that it starts no paid question
// after its time is up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'

const db = makeSupabaseMock()
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => db.from(t) }) }))
const explainBill = vi.fn()
vi.mock('../../shared/billExplainer.js', async (original) => ({ ...(await original<object>()), explainBill: (...a: unknown[]) => explainBill(...a) }))
vi.mock('../../etl/utils.js', async (original) => ({ ...(await original<object>()), logger: { info() {}, warn() {}, error() {}, debug() {} }, sleep: async () => {} }))

import { preWarmBillExplanations } from '../../etl/preWarmBillExplanations'
import { parseArgs } from '../../etl/run'

const config = { supabaseUrl: 'https://x', supabaseServiceKey: 'k', congressApiKey: 'c', openaiApiKey: 'o', dryRun: false } as never
const bill = (n: number, title: string) => ({ id: `119-hr-${n}`, title, crs_summary: null, introduced_at: `2026-01-0${n}` })

describe('the nightly explanations', () => {
  beforeEach(() => {
    vi.stubEnv('ETL_EXPLAIN_CONGRESSES', '119')
    db.reset()
    explainBill.mockReset()
    db.responses.bills = { data: [bill(1, 'Same Act'), bill(2, 'New Name Act'), bill(3, 'Never Explained Act'), bill(4, 'Old Row Act'), bill(5, 'Guessed Act')] }
    db.responses.roll_calls = { data: [] }
    db.responses.bill_explanations = [
      { data: [
        { bill_key: '119-hr-1', bill_title: 'Same  act', source_kind: 'bill-text' },
        { bill_key: '119-hr-2', bill_title: 'Old Name Act', source_kind: 'bill-text' },
        { bill_key: '119-hr-4', bill_title: null, source_kind: 'crs-summary' },
        { bill_key: '119-hr-5', bill_title: 'Guessed Act', source_kind: null },
      ] },
      { data: null, error: null },
    ]
  })
  afterEach(() => vi.unstubAllEnvs())

  it('writes one for a bill without any, and again where the title is another now or no source is named', async () => {
    explainBill.mockImplementation(async ({ title }) => ({ status: 'ok', row: { bill_title: title, explanation: 'x' }, usage: [] }))
    const result = await preWarmBillExplanations(config, 10)
    expect(explainBill.mock.calls.map(([{ title }]) => title).sort()).toEqual(['Guessed Act', 'Never Explained Act', 'New Name Act'])
    expect(result).toMatchObject({ stored: 3, errors: [] })
  })

  it('hands on the time its budget ends, and stops at the first bill that is late', async () => {
    vi.stubEnv('ETL_PREWARM_BUDGET_MS', '60000')
    explainBill.mockResolvedValue({ status: 'late', usage: [] })
    const began = Date.now()
    const result = await preWarmBillExplanations(config, 10)
    const { deadline } = explainBill.mock.calls[0][1]
    expect(deadline).toBeGreaterThanOrEqual(began + 60_000)
    expect(deadline).toBeLessThan(began + 90_000)
    expect(result).toMatchObject({ stored: 0, errors: [] })
    expect(db.ops('bill_explanations', 'upsert')).toEqual([])
  })
})

describe('the options of the import', () => {
  it('reads those it knows', () => {
    expect(parseArgs(['--days', '30', '--verbose'])).toMatchObject({ days: 30, verbose: true, backfillExplanations: false })
    expect(parseArgs([])).toMatchObject({ days: 7, dryRun: false })
  })

  it('starts nothing for one it does not know, such as an option of a step that is gone', () => {
    expect(() => parseArgs(['--enrich-only'])).toThrow('Nothing was started.')
  })
})
