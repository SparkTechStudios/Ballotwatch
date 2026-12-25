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
