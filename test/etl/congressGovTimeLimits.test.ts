import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The time limits that keep a slow Congress.gov from running the daily job
// past GitHub's 60-minute limit (see runSurvivesSlowCongressGov.test.ts):
// a per-request timeout, and deadlines in the bill listing, the CRS pass and
// the explanation pre-warm.

const clock = vi.hoisted(() => ({
  now: 1_000_000,
  jumpAfterList: null as null | number,
  // When set, the first bill detail moves the clock here and answers 503.
  detailFailsAt: null as null | number,
}))

const congressApi = vi.hoisted(() => ({
  calls: [] as string[],
}))

vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  sleep: async () => {},
  fetchCongressApi: async (endpoint: string) => {
    congressApi.calls.push(endpoint)
    if (/^\/bill\/119\/hr$/.test(endpoint)) {
      if (clock.jumpAfterList != null) clock.now = clock.jumpAfterList
      return {
        bills: [
          { congress: 119, type: 'HR', number: 1, title: 'Listed One Act' },
          { congress: 119, type: 'HR', number: 2, title: 'Listed Two Act' },
        ],
      }
    }
    if (/^\/bill\/119\/hr\/\d+$/.test(endpoint)) {
      if (clock.detailFailsAt != null) {
        clock.now = clock.detailFailsAt
        throw new Error('Congress API error: 503 Service Unavailable')
      }
      return { bill: { congress: 119, type: 'HR', number: endpoint.split('/').at(-1), title: 'Detailed Act', introducedDate: '2026-01-05' } }
    }
    if (/\/(committees|cosponsors)$/.test(endpoint)) return { committees: [], cosponsors: [] }
    if (/\/summaries$/.test(endpoint)) return { summaries: [] }
    throw new Error(`unexpected endpoint ${endpoint}`)
  },
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => {
    const chain = {
      select: () => chain,
      or: () => chain,
      order: () => chain,
      limit: () => Promise.resolve({ data: [{ id: '119-hr-5', title: 'HR 5', introduced_at: null, crs_summary: null, policy_area: null }], error: null }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
    }
    return { from: () => chain }
  },
}))

const config = { congressApiKey: 'k', supabaseUrl: 'u', supabaseServiceKey: 's', daysBack: 7, maxVotesPerRun: 100, dryRun: false } as never
const listOnly = {
  congress: 119,
  billTypes: ['hr'] as never,
  daysBack: null,
  maxListPagesPerType: 1,
  includeCommittees: false,
  includeCosponsors: false,
}

describe('time limits on Congress.gov work', () => {
  beforeEach(() => {
    congressApi.calls.length = 0
    clock.now = 1_000_000
    clock.jumpAfterList = null
    clock.detailFailsAt = null
    vi.spyOn(Date, 'now').mockImplementation(() => clock.now)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('the bill listing starts nothing once its deadline has passed', async () => {
    const { extractIntroducedBills } = await import('../../etl/extractIntroducedBills')
    const result = await extractIntroducedBills(config, { ...listOnly, deadline: clock.now - 1 })

    expect(congressApi.calls).toEqual([])
    expect(result.bills).toEqual([])
    expect(result.stats.errors).toEqual(['list hr page 0: stopped at the time limit'])
  })

  it('bills listed before the deadline still go out, with list-only data', async () => {
    clock.jumpAfterList = 2_000_000
    const { extractIntroducedBills } = await import('../../etl/extractIntroducedBills')
    const result = await extractIntroducedBills(config, { ...listOnly, deadline: 1_500_000 })

    // One list page, then no detail calls: the deadline passed while it loaded.
    expect(congressApi.calls).toEqual(['/bill/119/hr'])
    expect(result.bills.map((b) => [b.id, b.title])).toEqual([
      ['119-hr-1', 'Listed One Act'],
      ['119-hr-2', 'Listed Two Act'],
    ])
    expect(result.stats.detailed).toBe(0)
  })

  it('a request that fails after the deadline is not retried, and the bill gets nothing more', async () => {
    clock.detailFailsAt = 2_000_000
    const { extractIntroducedBills } = await import('../../etl/extractIntroducedBills')
    const result = await extractIntroducedBills(config, {
      ...listOnly, includeCommittees: true, includeCosponsors: true, maxDetailCalls: 5, deadline: 1_500_000,
    })

    // One detail attempt (no retries past the deadline), no committees or
    // cosponsors for that bill, and no detail for the next one.
    expect(congressApi.calls).toEqual(['/bill/119/hr', '/bill/119/hr/1'])
    expect(result.bills.map((b) => b.id)).toEqual(['119-hr-1', '119-hr-2'])
  })

  it('before the deadline a failed request is still retried three times', async () => {
    clock.detailFailsAt = 1_100_000
    const { extractIntroducedBills } = await import('../../etl/extractIntroducedBills')
    await extractIntroducedBills(config, { ...listOnly, maxDetailCalls: 1, deadline: 9_000_000 })

    expect(congressApi.calls.filter((c) => c === '/bill/119/hr/1')).toHaveLength(3)
  })

  it('without a deadline the bill listing details every bill, as before', async () => {
    const { extractIntroducedBills } = await import('../../etl/extractIntroducedBills')
    const result = await extractIntroducedBills(config, { ...listOnly, maxDetailCalls: 5 })

    expect(congressApi.calls).toEqual(['/bill/119/hr', '/bill/119/hr/1', '/bill/119/hr/2'])
    expect(result.stats.detailed).toBe(2)
  })

  it('the CRS pass starts no bill after the deadline', async () => {
    const { fetchCRSSummaries } = await import('../../etl/fetchCRS')
    const result = await fetchCRSSummaries(config, 5, clock.now - 1)

    expect(congressApi.calls).toEqual([])
    expect(result.billsProcessed).toBe(0)
  })

  it('the pre-warm reads nothing and calls no model once the deadline has passed', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    const supabase = await import('@supabase/supabase-js')
    const createClient = vi.spyOn(supabase, 'createClient')
    const { preWarmBillExplanations } = await import('../../etl/preWarmBillExplanations')
    const result = await preWarmBillExplanations(config, 10, clock.now - 1)

    expect(createClient).not.toHaveBeenCalled()
    expect(result.scanned).toBe(0)
    expect(result.errors).toEqual([])
  })
})

describe('a Congress.gov request', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('carries a timeout, so a hung origin is retried instead of waited on for minutes', async () => {
    const seen: Array<RequestInit | undefined> = []
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      seen.push(init)
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    const utils = await vi.importActual<typeof import('../../etl/utils.js')>('../../etl/utils.js')
    await utils.fetchCongressApi('/bill/119/hr', 'k')

    expect(seen[0]?.signal).toBeInstanceOf(AbortSignal)
    expect(seen[0]?.signal?.aborted).toBe(false)
    expect(utils.CONGRESS_REQUEST_TIMEOUT_MS).toBe(60_000)
  })

  // REGRESSION (round-3 review): retry() asked whether to retry before its
  // backoff wait and then started the next attempt even if the deadline had
  // passed during the wait.
  it('retry() asks again after its backoff wait, so no attempt starts past a deadline', async () => {
    const utils = await vi.importActual<typeof import('../../etl/utils.js')>('../../etl/utils.js')
    const deadline = Date.now() + 10
    let attempts = 0
    await expect(
      utils.retry(async () => { attempts++; throw new Error('503') }, 3, 30, () => Date.now() < deadline)
    ).rejects.toThrow('503')
    expect(attempts).toBe(1)
  })

  it('treats a timeout as transient, so retry() tries again', async () => {
    const utils = await vi.importActual<typeof import('../../etl/utils.js')>('../../etl/utils.js')
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    expect(utils.isTransientCongressError(timeout as unknown as Error)).toBe(true)
  })
})
