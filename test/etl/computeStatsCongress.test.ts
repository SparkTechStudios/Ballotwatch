import { afterEach, expect, it, vi } from 'vitest'
import { computeMemberStats } from '../../etl/computeStats.js'
import type { ETLConfig } from '../../etl/types.js'

const config = { supabaseUrl: 'https://example.supabase.co', supabaseServiceKey: 'test-key' } as ETLConfig
const votes = [
  { politician_id: 'P000197', roll_call_id: 'house-119-2-123', position: 'Yea' },
  { politician_id: 'P000197', roll_call_id: 'house-120-1-1', position: 'Nay' },
  { politician_id: 'P000197', roll_call_id: 'senate-120-1-1', position: 'Yea' },
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each([
  ['2027-01-02T23:00:00Z', 119, 1, 0],
  ['2027-01-03T12:00:00Z', 120, 2, 1],
])('scopes both stats writes to the given Congress on %s', async (now, congress, total, nays) => {
  vi.setSystemTime(new Date(now))
  const writes: Record<string, unknown> = {}
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    const url = new URL(input)
    const table = url.pathname.split('/').at(-1)!
    if (init.method === 'POST') {
      writes[table] = JSON.parse(init.body as string)
      return new Response(null, { status: 201 })
    }
    if (table === 'politicians') return Response.json([{ id: 'P000197', party: 'D' }])
    const filter = url.searchParams.get('or')
    expect(filter).toBe(`(roll_call_id.like.house-${congress}-%,roll_call_id.like.senate-${congress}-%)`)
    return Response.json(votes.filter((vote) => vote.roll_call_id.split('-')[1] === String(congress)))
  }))

  expect(await computeMemberStats(config)).toEqual({ membersProcessed: 1, errors: [] })
  expect(writes.member_stats).toEqual([
    expect.objectContaining({ congress, total_votes: total, nay_count: nays, yea_count: total - nays }),
  ])
  expect(writes.roll_call_stats).toHaveLength(total)
  expect(writes.roll_call_stats).toEqual(votes
    .filter((vote) => vote.roll_call_id.split('-')[1] === String(congress))
    .map((vote) => expect.objectContaining({ roll_call_id: vote.roll_call_id })))
})

// Value: protects=member totals after an election of the Speaker; fails_when=a vote by name reads as missed, or moves party loyalty; why_new=votes by name are in total_votes only; seam=fetch
it('counts a vote by name in the total only: not missed, and no part of party loyalty', async () => {
  const rows = [
    { politician_id: 'P000197', roll_call_id: 'house-119-1-2', position: 'Candidate' },
    { politician_id: 'P000197', roll_call_id: 'house-119-1-3', position: 'Yea' },
    { politician_id: 'P000197', roll_call_id: 'house-119-1-4', position: 'Not Voting' },
  ]
  const writes: Record<string, any[]> = {}
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    const table = new URL(input).pathname.split('/').at(-1)!
    if (init.method === 'POST') { writes[table] = JSON.parse(init.body as string); return new Response(null, { status: 201 }) }
    return Response.json(table === 'politicians' ? [{ id: 'P000197', party: 'Democrat' }] : rows)
  }))
  expect((await computeMemberStats(config, 119)).errors).toEqual([])
  expect(writes.member_stats[0]).toMatchObject({ total_votes: 3, yea_count: 1, nay_count: 0, present_count: 0, not_voting_count: 1, party_loyalty_pct: 100 })
  expect(writes.roll_call_stats.find((r) => r.roll_call_id === 'house-119-1-2')).toMatchObject({ dem_yea: 0, dem_nay: 0, rep_yea: 0, rep_nay: 0 })
})

// Value: protects=the party figure of the two senators who caucus with the Democrats, and of whoever breaks with a party once; fails_when=they
// are compared with each other only, or an exception is rounded away; why_new=Sanders had 84% instead of 94% and King 99% instead of 88%
// (review of December 27, 2026); seam=fetch
it('compares Sanders and King with the Democrats', async () => {
  const party: Record<string, string> = { S000033: 'Independent', K000383: 'Independent', D1: 'Democrat', D2: 'Democratic', D3: 'D', K000401: 'Independent', R1: 'Republican' }
  // The Democrats vote yes on the first, no on the second, and are split two and two (with Sanders absent and King voting) on the third.
  const answers: Record<string, string[]> = {
    S000033: ['Yea', 'Nay', 'Not Voting'], K000383: ['Nay', 'Nay', 'Yea'], D1: ['Yea', 'Nay', 'Yea'], D2: ['Yea', 'Nay', 'Nay'], D3: ['Yea', 'Yea', 'Nay'], K000401: ['Yea', 'Yea', 'Yea'], R1: ['Nay', 'Nay', 'Nay'],
  }
  const rows = Object.entries(answers).flatMap(([id, said]) => said.map((position, n) => ({ politician_id: id, roll_call_id: `senate-119-1-${n + 1}`, position })))
  const writes: Record<string, any[]> = {}
  vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
    const table = new URL(input).pathname.split('/').at(-1)!
    if (init.method === 'POST') { writes[table] = JSON.parse(init.body as string); return new Response(null, { status: 201 }) }
    return Response.json(table === 'politicians' ? Object.entries(party).map(([id, name]) => ({ id, party: name })) : rows)
  }))
  expect((await computeMemberStats(config, 119)).errors).toEqual([])
  // K000401 is Kevin Kiley, whom the readers of this figure leave out. The live column takes no null: one would stop the import.
  expect(Object.fromEntries(writes.member_stats.map((row) => [row.politician_id, row.party_loyalty_pct]))).toEqual({
    S000033: 100, K000383: 33, D1: 67, D2: 67, D3: 33, K000401: 100, R1: 100,
  })
  expect(writes.roll_call_stats.map((row) => [row.dem_yea, row.dem_nay, row.rep_nay, row.ind_yea])).toEqual([[4, 1, 1, 1], [1, 4, 1, 1], [2, 2, 1, 1]])
})
