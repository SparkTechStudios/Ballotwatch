import { afterEach, describe, expect, it, vi } from 'vitest'

// The deadline on an open-ended loop of the daily job: fetching each roll
// call's member votes. See runSurvivesSlowCongressGov.test.ts for why the job
// needs it.

const congressApi = vi.hoisted(() => ({
  calls: [] as string[],
  // When set, a House roll call's detail answers with a real vote and moves
  // the clock here, as a slow Congress.gov would.
  detailMovesClockTo: null as null | number,
  // When set, every House roll-call detail request times out.
  detailTimesOut: false,
}))
const clock = vi.hoisted(() => ({ now: 0 }))

vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  sleep: async () => {},
  fetchCongressApi: async (endpoint: string) => {
    congressApi.calls.push(endpoint)
    if (endpoint === '/house-vote/119') {
      return {
        houseRollCallVotes: [
          { congress: 119, rollCallNumber: 330, sessionNumber: 2, startDate: '2026-12-04T15:00:00Z' },
          { congress: 119, rollCallNumber: 331, sessionNumber: 2, startDate: '2026-12-04T16:00:00Z' },
        ],
      }
    }
    if (endpoint.startsWith('/member')) return { members: [] }
    if (congressApi.detailTimesOut && /^\/house-vote\/119\/2\/\d+$/.test(endpoint)) {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    }
    if (congressApi.detailMovesClockTo != null && /^\/house-vote\/119\/2\/\d+$/.test(endpoint)) {
      clock.now = congressApi.detailMovesClockTo
      return {
        houseRollCallVote: {
          congress: 119, sessionNumber: 2, rollCallNumber: 330, startDate: '2026-12-04T15:00:00Z',
          voteQuestion: 'On Passage', result: 'Passed',
        },
      }
    }
    // A roll call's detail or member list: an empty answer is enough here.
    if (/^\/house-vote\/119\/\d+\/\d+/.test(endpoint)) return {}
    throw new Error(`Congress API error: 404 Not Found for ${endpoint}`)
  },
}))

const config = {
  congressApiKey: 'k', supabaseUrl: 'u', supabaseServiceKey: 's',
  daysBack: 7, maxVotesPerRun: 100, dryRun: true,
} as never

describe('deadlines on roll calls', () => {
  afterEach(() => {
    congressApi.calls.length = 0
    congressApi.detailMovesClockTo = null
    congressApi.detailTimesOut = false
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  // senate.gov is reached with plain fetch; answer 404 so only the House path runs.
  const stubFetch = () => {
    const spy = vi.fn(async (_url: string, _init?: RequestInit) => new Response('not found', { status: 404 }))
    vi.stubGlobal('fetch', spy)
    return spy
  }

  it('starts no request after the deadline, and reports both chambers as cut short', async () => {
    const fetchSpy = stubFetch()
    const { extractRecentVotes } = await import('../../etl/extractHouseVotes')
    const report = { skippedForTime: 0, cutShort: [] as string[] }
    const votes = await extractRecentVotes(config, new Date('2026-12-06T06:00:00Z'), Date.now() - 1, report)

    expect(votes).toEqual([])
    expect(congressApi.calls).toEqual([])
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(report.cutShort).toEqual(['House 119', 'Senate 119'])
  })

  // REGRESSION (round-2 review, 2026-12-06): the House and Senate shared one
  // deadline, so House roll calls timing out could use all of it and skip a
  // healthy senate.gov.
  it('a slow House leaves the Senate its share, and a roll call cut off halfway is dropped whole', async () => {
    clock.now = 1_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => clock.now)
    const deadline = clock.now + 100_000
    // The House may use 60% of the time; this detail ends at 70%.
    congressApi.detailMovesClockTo = clock.now + 70_000
    const fetchSpy = stubFetch()
    const { extractRecentVotes } = await import('../../etl/extractHouseVotes')
    const report = { skippedForTime: 0, cutShort: [] as string[] }
    await extractRecentVotes(config, new Date('2026-12-06T06:00:00Z'), deadline, report)

    // Roll call 330's detail came back after the House deadline: its member
    // list is never requested, and 331 is never started.
    expect(congressApi.calls).toContain('/house-vote/119/2/330')
    expect(congressApi.calls.some((c) => c.startsWith('/house-vote/119/2/330/members'))).toBe(false)
    expect(congressApi.calls).not.toContain('/house-vote/119/2/331')
    expect(report.skippedForTime).toBe(2)
    expect(report.cutShort).toEqual(['House 119'])
    // The Senate still ran: its member lookup and both senate.gov vote menus.
    expect(congressApi.calls.some((c) => c.startsWith('/member/congress/119'))).toBe(true)
    const senateUrls = fetchSpy.mock.calls.map(([url]) => String(url)).filter((u) => u.includes('senate.gov'))
    expect(senateUrls).toHaveLength(2)
    for (const [, init] of fetchSpy.mock.calls) expect((init as RequestInit)?.signal).toBeInstanceOf(AbortSignal)
  })

  it('without a deadline every roll call in the window is requested, as before', async () => {
    stubFetch()
    const { extractRecentVotes } = await import('../../etl/extractHouseVotes')
    await extractRecentVotes(config, new Date('2026-12-06T06:00:00Z'))

    expect(congressApi.calls.filter((c) => /^\/house-vote\/119\/2\/33[01]$/.test(c))).toEqual([
      '/house-vote/119/2/330',
      '/house-vote/119/2/331',
    ])
  })

  // REGRESSION (round-3 review, 2026-12-06): a roll call whose request timed
  // out was logged and dropped, and the run still counted as complete, so the
  // freshness marker moved on with that roll call missing.
  it('a House roll call that times out counts as missing', async () => {
    congressApi.detailTimesOut = true
    stubFetch()
    const { extractRecentVotes } = await import('../../etl/extractHouseVotes')
    const report = { skippedForTime: 0, cutShort: [] as string[] }
    await extractRecentVotes(config, new Date('2026-12-06T06:00:00Z'), Number.POSITIVE_INFINITY, report)

    expect(report.cutShort).toEqual(['House 119'])
    expect(report.skippedForTime).toBe(2)
  })

  it('a Senate roll call that times out counts as missing', async () => {
    const menu = `<vote_summary><congress>119</congress><session>2</session><votes><vote>
      <vote_number>00300</vote_number><vote_date>04-Dec</vote_date>
      <issue>H.R. 1</issue><question>On Passage</question><result>Passed</result>
    </vote></votes></vote_summary>`
    vi.stubGlobal('fetch', async (url: string) => {
      const u = String(url)
      if (u.includes('vote_menu_119_2')) return new Response(menu, { status: 200 })
      if (u.includes('vote_119_2_00300')) throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      return new Response('not found', { status: 404 })
    })
    const { extractRecentVotes } = await import('../../etl/extractHouseVotes')
    const report = { skippedForTime: 0, cutShort: [] as string[] }
    await extractRecentVotes(config, new Date('2026-12-06T06:00:00Z'), Number.POSITIVE_INFINITY, report)

    expect(report.cutShort).toContain('Senate 119')
  })
})
