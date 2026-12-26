import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// REGRESSION: on 2026-12-05 and 2026-12-06 Congress.gov answered the bill
// listing with 502s and 503s, each after about two minutes. The introduced-bills
// phase took 43 minutes instead of 5, and GitHub cancelled the daily job at
// its 60-minute limit. The day's roll calls had been fetched in three minutes
// but were only written after that phase, so two days of votes never reached
// the site, and neither did their stats.
// Now the votes, their stats and the freshness marker are written first, and
// every phase that waits on Congress.gov stops by a deadline the job can
// still finish inside.

const state = vi.hoisted(() => ({
  events: [] as string[],
  votesDeadline: null as null | number,
  listOptions: null as null | { congress: number; deadline?: number },
  introOptions: null as null | { congress: number; deadline?: number; inFiles?: Set<string>; known?: unknown; askAgain?: Set<string>; list?: unknown },
  filesOptions: null as null | { congress: number; deadline?: number; list?: unknown },
  list: new Map([['119-hr-1', { title: 'Listed Act' }]]),
  listFails: false,
  crsDeadline: null as null | number,
  prewarmDeadline: null as null | number,
  introFails: false,
  termsFail: false,
  filesFail: false,
  votesLoadErrors: [] as string[],
  billsLoad: 'ok' as 'ok' | 'errors' | 'throws',
  marked: 0,
  votesCutShort: false,
  voteFailed: false,
  misread: false,
  introBillId: '119-hr-9612',
  billsLoaded: null as null | Map<string, Record<string, unknown>>,
  dates: null as null | Map<string, number>,
  whole: null as null | Map<string, number>,
  known: new Map([['119-hr-1', 5]]),
  knownFails: false,
  wholeFails: false,
  missing: [] as { table: string; row: Record<string, string | null> }[],
  takenOut: null as null | unknown[],
  takeOutFails: false,
}))

vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  loadConfig: () => ({
    congressApiKey: 'x',
    supabaseUrl: 'https://x',
    supabaseServiceKey: 'x',
    daysBack: 7,
    maxVotesPerRun: 100,
    dryRun: false,
  }),
}))
vi.mock('../../etl/extractHouseVotes.js', () => ({
  extractRecentVotes: async (
    _config: unknown, _now: Date, deadline: number,
    report: { skippedForTime: number; cutShort: string[]; failed?: string[] },
  ) => {
    state.events.push('extract votes')
    state.votesDeadline = deadline
    if (state.votesCutShort) {
      report.skippedForTime = 4
      report.cutShort.push('House 119')
    }
    if (state.voteFailed) report.failed = ['house-119-2-331 could not be read: 503.']
    return [
      {
        vote: {
          congress: 119, chamber: 'House', session: 2, rollNumber: 330, date: '2026-12-04',
          updateDate: '2026-12-04', question: 'On Passage', description: '', voteType: 'YEA-AND-NAY',
          result: 'Passed', bill: { congress: 119, type: 'HR', number: 3495 }, votes: [],
        },
        memberVotes: [],
        rawResponse: '',
      },
      ...(state.misread ? [{
        vote: {
          congress: 119, chamber: 'House', session: 2, rollNumber: 331, date: '2026-12-04',
          updateDate: '2026-12-04', question: 'On Passage', description: '', voteType: 'YEA-AND-NAY',
          result: 'Passed', bill: undefined, votes: [],
        },
        memberVotes: [{ member: { bioguideId: 'A000375', name: 'Jodey Arrington', party: 'R', state: 'TX' }, votePosition: 'Paired' }],
        rawResponse: '',
      }] : []),
    ]
  },
}))
vi.mock('../../etl/extractIntroducedBills.js', () => ({
  listBills: async (_config: unknown, options: { congress: number; deadline?: number }) => {
    state.events.push(`bill list ${options.congress}`)
    state.listOptions = options
    return state.listFails ? { bills: new Map(), errors: ['list hr page 0: Congress API error: 502 Bad Gateway'] } : { bills: state.list, errors: [] }
  },
  extractIntroducedBills: async (_config: unknown, options: { congress: number; deadline?: number }) => {
    state.events.push('introduced bills')
    state.introOptions = options
    if (state.introFails) throw new Error('Congress API error: 502 Bad Gateway')
    return {
      bills: [{
        id: state.introBillId, title: 'A Real Title Act', introduced_at: '2026-10-01', summary: null,
        crs_summary: null, policy_area: null, source_url: 'https://www.congress.gov/x',
        sponsor_bioguide_id: 'A000375', sponsor_name: 'Jodey Arrington', sponsor_party: 'R',
        sponsor_state: 'TX', legislative_stage: 'passed_one',
      }],
      routings: [], cosponsors: [], unknownCommitteeCodes: [], dates: new Map([[state.introBillId, 7], ['119-hr-2', 7.5]]),
      stats: { listed: 1, unchanged: 0, detailed: 1, emitted: 1, routingsEmitted: 0, cosponsorsEmitted: 0, errors: [] },
    }
  },
}))
vi.mock('../../etl/load.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/load.js')>()),
  checkTablesExist: async () => true,
  getExistingCounts: async () => ({}),
  loadToSupabase: async (data: { votes: unknown[]; rollCalls: Map<string, unknown>; bills: Map<string, unknown> }) => {
    const isVotes = data.rollCalls.size > 0
    state.events.push(isVotes ? 'load votes' : 'load bills')
    if (!isVotes) state.billsLoaded = data.bills as never
    if (!isVotes && state.billsLoad === 'throws') throw new Error('fetch failed')
    const errors = isVotes
      ? [...state.votesLoadErrors]
      : state.billsLoad === 'errors' ? ['Routings upsert error: timeout'] : []
    return {
      politiciansUpserted: 0, billsUpserted: data.bills.size, rollCallsUpserted: data.rollCalls.size,
      votesInserted: data.votes.length, errors,
    }
  },
}))
vi.mock('../../etl/computeStats.js', () => ({
  computeMemberStats: async (_config: unknown, congress: number) => {
    state.events.push(`stats ${congress}`)
    return { membersProcessed: 1, errors: [] }
  },
}))
vi.mock('../../etl/memberTerms.js', () => ({
  syncMemberTerms: async () => {
    state.events.push('member terms')
    if (state.termsFail) throw new Error('nothing written: it would end the terms of 30 members')
  },
}))
vi.mock('../../etl/billFacts.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/billFacts.js')>()),
  syncBillFacts: async (_db: unknown, options: { congress: number; deadline?: number }) => {
    state.events.push(`bill files ${options.congress}`)
    state.filesOptions = options
    if (state.filesFail) throw new Error('nothing written: BILLSTATUS-119-hr.zip is not there')
    return { inFiles: new Set(['119-hr-1']), missing: state.missing }
  },
  takeOut: async (_db: unknown, ...what: [missing: unknown[], rows: unknown, dates: unknown]) => {
    if (what[0].length) state.events.push('take out')
    state.takenOut = what
    if (state.takeOutFails) throw new Error('bill_cosponsors: down')
  },
  readDates: async () => {
    if (state.knownFails) throw new Error('etl_metadata: down')
    return state.known
  },
  rememberDates: async (_db: unknown, congress: number, dates: Map<string, number>, { part = false } = {}) => {
    state.events.push(`dates ${congress}${part ? ' in part' : ''}`)
    if (!part && state.wholeFails) throw new Error('etl_metadata: down')
    state[part ? 'dates' : 'whole'] = dates
  },
}))
vi.mock('../../etl/fetchCRS.js', () => ({
  fetchCRSSummaries: async (_config: unknown, _max: unknown, deadline: number) => {
    state.events.push('crs')
    state.crsDeadline = deadline
    return { errors: [] }
  },
}))
vi.mock('../../etl/preWarmBillExplanations.js', () => ({
  preWarmBillExplanations: async (_config: unknown, _max: unknown, deadline: number) => {
    state.events.push('pre-warm')
    state.prewarmDeadline = deadline
    return { scanned: 0, errors: [] }
  },
}))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (table: string) => ({
      upsert: async () => {
        if (table === 'etl_metadata') {
          state.marked++
          state.events.push('marker')
        }
        return { error: null }
      },
    }),
  }),
}))

const options = {
  dryRun: false, backfillExplanations: false, skipPrewarm: false, days: 7, verbose: false,
}
const MINUTE = 60_000
const workflowTimeout = Number(
  /timeout-minutes:\s*(\d+)/.exec(
    readFileSync(resolve(__dirname, '../../.github/workflows/etl-daily.yml'), 'utf8')
  )?.[1]
)

// These cases are from the 119th Congress. The date stands still, so they hold after January 3, 2027.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T15:00:00Z') })

describe('daily ETL with a slow Congress.gov', () => {
  beforeEach(() => {
    state.events.length = 0
    state.votesDeadline = null
    state.listOptions = null
    state.introOptions = null
    state.filesOptions = null
    state.listFails = false
    state.crsDeadline = null
    state.prewarmDeadline = null
    state.introFails = false
    state.termsFail = false
    state.filesFail = false
    state.knownFails = false
    state.wholeFails = false
    state.votesLoadErrors = []
    state.billsLoad = 'ok'
    state.marked = 0
    state.votesCutShort = false
    state.voteFailed = false
    state.misread = false
    state.introBillId = '119-hr-9612'
    state.billsLoaded = null
    state.missing = []
    state.takenOut = null
    state.takeOutFails = false
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('writes the votes, their stats and the freshness marker before anything waits on the bill listing', async () => {
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(result.errors).toEqual([])
    expect(state.events).toEqual([
      'extract votes',
      'load votes',
      'stats 119',
      'marker',
      'member terms',
      'bill list 119',
      'bill files 119',
      'introduced bills',
      'dates 119 in part',
      'load bills',
      'dates 119',
      'crs',
      'pre-warm',
    ])
    expect(state.marked).toBe(1)
  })

  it('still records the votes, stats and a successful run when the bill listing fails', async () => {
    state.introFails = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.events.slice(0, 3)).toEqual(['extract votes', 'load votes', 'stats 119'])
    expect(state.events).not.toContain('load bills')
    expect(result.success).toBe(true)
    expect(state.marked).toBe(1)
    expect(result.errors.join('\n')).toContain('Introduced bills: Congress API error: 502')
  })

  it('reports a failed look at who serves, and carries on: votes, marker, bills and a successful run', async () => {
    state.termsFail = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.events.filter((event) => !event.startsWith('stats')))
      .toEqual(['extract votes', 'load votes', 'marker', 'member terms', 'bill list 119', 'bill files 119', 'introduced bills', 'dates 119 in part', 'load bills', 'dates 119', 'crs', 'pre-warm'])
    expect(result.success).toBe(true)
    expect(result.errors).toEqual(['Member terms: nothing written: it would end the terms of 30 members'])
  })

  it('tells the bill listing which bills Congress\'s files hold', async () => {
    const { runETLPipeline } = await import('../../etl/run.js')
    await runETLPipeline(options)

    expect(state.filesOptions).toMatchObject({ congress: 119 })
    expect(state.introOptions!.inFiles).toEqual(new Set(['119-hr-1']))
    // Before and after, so that the next files put nothing older in the place of what came over the API.
    expect(state.dates).toEqual(new Map([['119-hr-9612', 7], ['119-hr-2', 7.5]]))
    expect(state.whole).toEqual(state.dates)
    expect(state.introOptions!.known).toBe(state.known)
    // One list for both.
    expect(state.filesOptions!.list).toBe(state.list)
    expect(state.introOptions!.list).toBe(state.list)
  })

  it('asks Congress.gov about what the files lack, and has it taken out after everything is written', async () => {
    state.missing = [{ table: 'bill_cosponsors', row: { bill_id: '119-hr-3046', bioguide_id: 'A000370' } }]
    const { runETLPipeline } = await import('../../etl/run.js')
    const last = async () => { state.events.length = 0; return [await runETLPipeline(options), state.events.slice(-5)] as const }

    const [result, events] = await last()
    expect(events).toEqual(['load bills', 'dates 119', 'take out', 'crs', 'pre-warm'])
    expect(result.errors).toEqual([])
    expect(state.introOptions!.askAgain).toEqual(new Set(['119-hr-3046']))
    expect(state.takenOut).toEqual([state.missing, { bill_cosponsors: [], bill_committee_routings: [] }, state.whole])

    // If that fails, the next night asks again. After a night that did not write everything, nothing is taken out.
    state.takeOutFails = true
    expect((await last())[0].success).toBe(true)
    state.billsLoad = 'errors'
    expect((await last())[1]).toEqual(['introduced bills', 'dates 119 in part', 'load bills', 'crs', 'pre-warm'])
  })

  it('goes on without the list, and says that it could not be read', async () => {
    state.listFails = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.events).toContain('bill files 119')
    expect(state.events.at(-1)).toBe('pre-warm')
    expect(result.success).toBe(true)
    expect(result.errors).toEqual(['list hr page 0: Congress API error: 502 Bad Gateway'])
  })

  // The last bills of the 119th Congress are signed in January 2027.
  it.each([
    ['2027-01-03T06:00:00Z', ['bill list 119', 'bill files 119', 'introduced bills', 'dates 119 in part', 'load bills', 'dates 119'], 119],
    ['2027-01-03T17:30:00Z', ['bill list 120', 'bill files 120', 'introduced bills', 'dates 120 in part', 'load bills', 'dates 120', 'bill list 119', 'bill files 119'], 120],
    ['2027-03-03T06:00:00Z', ['bill list 120', 'bill files 120', 'introduced bills', 'dates 120 in part', 'load bills', 'dates 120', 'bill list 119', 'bill files 119'], 120],
    ['2027-03-05T06:00:00Z', ['bill list 120', 'bill files 120', 'introduced bills', 'dates 120 in part', 'load bills', 'dates 120'], 120],
  ])('at %s it reads the bills of the Congress that sits, and in its first weeks those of the one before', async (now, events, sitting) => {
    vi.setSystemTime(new Date(now))
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'))

    expect(state.events.slice(state.events.indexOf('member terms') + 1, -2)).toEqual(events)
    expect(state.introOptions!.congress).toBe(sitting)
    expect(result.errors).toEqual([])
  })

  it('goes on when the files of the old Congress cannot be used', async () => {
    vi.setSystemTime(new Date('2027-01-10T06:00:00Z'))
    state.filesFail = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)
    vi.setSystemTime(new Date('2026-12-15T15:00:00Z'))

    expect(state.events.slice(-4)).toEqual(['bill list 119', 'bill files 119', 'crs', 'pre-warm'])
    expect(state.marked).toBe(1)
    expect(result.success).toBe(true)
  })

  it('reports files it could not use, and carries on as if there were none', async () => {
    state.filesFail = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    const at = state.events.indexOf('bill files 119')
    expect(state.events.slice(at, at + 4)).toEqual(['bill files 119', 'introduced bills', 'dates 119 in part', 'load bills'])
    expect(state.events.at(-1)).toBe('pre-warm')
    expect(state.introOptions!.inFiles).toBeUndefined()
    expect(state.marked).toBe(1)
    expect(result.success).toBe(true)
    expect(result.errors).toEqual(['Bill files: nothing written: BILLSTATUS-119-hr.zip is not there'])
  })

  it('marks the votes fresh even when writing the bills reports errors, and still exits as failed', async () => {
    state.billsLoad = 'errors'
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.marked).toBe(1)
    expect(result.success).toBe(false)
    expect(result.errors).toContain('Routings upsert error: timeout')
    // Whatever is missing now is asked for again tomorrow.
    expect(state.events).not.toContain('dates 119')
  })

  it('carries on past a bills write that throws: CRS and pre-warm run and the votes are marked fresh', async () => {
    state.billsLoad = 'throws'
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.events.slice(-2)).toEqual(['crs', 'pre-warm'])
    expect(state.marked).toBe(1)
    expect(result.success).toBe(false)
    expect(result.errors).toContain('Bills load: fetch failed')
    expect(state.events).not.toContain('dates 119')
  })

  it('is a good run when only the mark at the end cannot be saved', async () => {
    state.wholeFails = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(result).toMatchObject({ success: true, errors: [] })
    expect(state.events.at(-1)).toBe('pre-warm')
  })

  it('leaves the bills to the next night when it cannot read what it remembers', async () => {
    state.knownFails = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.introOptions).toBeNull()
    expect(state.events).not.toContain('load bills')
    expect(state.events.at(-1)).toBe('pre-warm')
    expect(result).toMatchObject({ success: true, errors: ['Introduced bills: etl_metadata: down'] })
  })

  it('loads the votes it has when the fetch is cut short, but keeps the marker where it was and fails', async () => {
    state.votesCutShort = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.events.slice(0, 3)).toEqual(['extract votes', 'load votes', 'stats 119'])
    expect(state.marked).toBe(0)
    expect(result.success).toBe(false)
    expect(result.errors).toContain('Votes: time limit reached in House 119; 4 roll calls wait for the next run')
  })

  it('leaves out a roll call it could not read right, loads the rest, keeps the marker where it was and fails', async () => {
    state.misread = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.events.slice(0, 3)).toEqual(['extract votes', 'load votes', expect.stringMatching(/^stats /)])
    expect(result.loadResult).toMatchObject({ rollCallsUpserted: 1 })
    expect(state.marked).toBe(0)
    expect(result.success).toBe(false)
    expect(result.errors).toEqual([expect.stringMatching(/^house-119-2-331 was not stored: .*"Paired", which we do not know\. The next run tries again\.$/)])
  })

  it('loads the rest, keeps the marker where it was and fails when a roll call could not be read at all', async () => {
    state.voteFailed = true
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.events.slice(0, 3)).toEqual(['extract votes', 'load votes', 'stats 119'])
    expect(state.marked).toBe(0)
    expect(result.success).toBe(false)
    expect(result.errors).toContain('house-119-2-331 could not be read: 503.')
  })

  it('a bill both feeds produce is written once, with the listing\'s title, sponsor and stage', async () => {
    state.introBillId = '119-hr-3495'
    const { runETLPipeline } = await import('../../etl/run.js')
    await runETLPipeline(options)

    const bill = state.billsLoaded?.get('119-hr-3495')
    expect([...state.billsLoaded!.keys()]).toEqual(['119-hr-3495'])
    expect(bill).toMatchObject({
      title: 'A Real Title Act',
      introduced_at: '2026-10-01',
      sponsor_name: 'Jodey Arrington',
      legislative_stage: 'passed_one',
    })
  })

  it('does not mark the run fresh when the votes themselves fail to write', async () => {
    state.votesLoadErrors = ['Votes upsert error: timeout']
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)

    expect(state.marked).toBe(0)
    expect(result.success).toBe(false)
  })

  it('gives every Congress.gov phase a deadline the job can finish inside', async () => {
    const before = Date.now()
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)
    const start = result.startTime.getTime()

    expect(start).toBeGreaterThanOrEqual(before)
    const jobDeadline = state.crsDeadline!
    expect(state.prewarmDeadline).toBe(jobDeadline)
    expect(jobDeadline - start).toBe(50 * MINUTE)
    // Work already running at the deadline may finish after it; the process
    // ends itself WATCHDOG_GRACE_MINUTES later. GitHub's limit has to leave
    // room for that plus checkout and install.
    const { WATCHDOG_GRACE_MINUTES } = await import('../../etl/run.js')
    expect(Number.isFinite(workflowTimeout)).toBe(true)
    expect(jobDeadline - start + WATCHDOG_GRACE_MINUTES * MINUTE).toBeLessThanOrEqual((workflowTimeout - 10) * MINUTE)

    // The roll calls get 20 minutes to fetch.
    expect(state.votesDeadline! - start).toBe(20 * MINUTE)

    // The list of all bills gets 10 minutes, and Congress's files of them 10 more.
    expect(state.listOptions!.deadline! - start).toBeGreaterThan(9 * MINUTE)
    expect(state.listOptions!.deadline! - Date.now()).toBeLessThanOrEqual(10 * MINUTE)
    expect(state.filesOptions!.deadline! - start).toBeGreaterThan(9 * MINUTE)
    expect(state.filesOptions!.deadline! - Date.now()).toBeLessThanOrEqual(10 * MINUTE)

    // The bill listing gets 25 minutes of its own, never past the job's deadline.
    const introDeadline = state.introOptions!.deadline!
    expect(introDeadline).toBeLessThanOrEqual(jobDeadline)
    expect(introDeadline - start).toBeGreaterThan(24 * MINUTE)
    expect(introDeadline - Date.now()).toBeLessThanOrEqual(25 * MINUTE)
  })

  it('ETL_TIME_LIMITS=off (the 600-day backfill) sets no deadline at all', async () => {
    vi.stubEnv('ETL_TIME_LIMITS', 'off')
    const { runETLPipeline } = await import('../../etl/run.js')
    await runETLPipeline(options)

    expect(state.votesDeadline).toBe(Number.POSITIVE_INFINITY)
    expect(state.listOptions!.deadline).toBeUndefined()
    expect(state.filesOptions!.deadline).toBeUndefined()
    expect(state.introOptions!.deadline).toBe(Number.POSITIVE_INFINITY)
    expect(state.crsDeadline).toBe(Number.POSITIVE_INFINITY)
    expect(state.prewarmDeadline).toBe(Number.POSITIVE_INFINITY)
  })

  it('the 600-day procedural backfill runs with time limits off', () => {
    const workflow = readFileSync(resolve(__dirname, '../../.github/workflows/etl-procedural-backfill.yml'), 'utf8')
    expect(workflow).toMatch(/ETL_TIME_LIMITS:\s*'off'/)
  })

  it('reads both budgets from the environment', async () => {
    vi.stubEnv('ETL_JOB_BUDGET_MINUTES', '20')
    vi.stubEnv('ETL_INTRO_BILLS_BUDGET_MINUTES', '30')
    const { runETLPipeline } = await import('../../etl/run.js')
    const result = await runETLPipeline(options)
    const start = result.startTime.getTime()

    expect(state.crsDeadline! - start).toBe(20 * MINUTE)
    // A bill budget longer than the job's is cut to the job's deadline.
    expect(state.introOptions!.deadline).toBe(state.crsDeadline)
  })
})
