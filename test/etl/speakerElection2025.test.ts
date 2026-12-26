// Value: protects=the election of January 3, 2025 as the House Clerk published it: each member's name, no missed vote for it, and the two pages people open;
//   fails_when=a member who named somebody is stored, counted or shown as "Not Voting", or an ordinary vote comes out any different;
//   why_new=the other tests of these elections use small ballots written for the test; seam=the Clerk's two files stand in for Congress.gov, the rows made from them for the database
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { shell } from '../fixtures/pages.js'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'

// clerk.house.gov/evs/2025/roll002.xml and roll007.xml, byte for byte. Roll 7
// (H.R. 23, January 9, 2025) is the ordinary vote: the same 434 members, and
// all four plain answers.
const SPEAKER = 'house-119-1-2'
const ORDINARY = 'house-119-1-7'
const FILES: Record<number, string> = Object.fromEntries(['002', '007'].map((roll) => [Number(roll), readFileSync(resolve(__dirname, `../fixtures/clerk/2025-roll${roll}.xml`), 'utf8')]))

// Read without the importer's own parser, so that a mistake there shows.
const official = (roll: number) =>
  [...FILES[roll].matchAll(/name-id="(\w+)"[^>]* party="(\w)" state="(\w\w)"[^>]*>([^<]*)<\/legislator>\s*<vote>([^<]*)</g)]
    .map(([, bioguideID, voteParty, voteState, lastName, voteCast]) => ({ bioguideID, voteParty, voteState, firstName: 'Rep.', lastName, voteCast }))
const tally = (answers: string[]) => answers.reduce<Record<string, number>>((n, a) => ({ ...n, [a]: (n[a] ?? 0) + 1 }), {})

const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (table: string) => db.from(table) } }))
vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  sleep: async () => {},
  // Congress.gov, with the answers of the Clerk's files, 250 members to a page.
  fetchCongressApi: async (endpoint: string, _key: string, { offset = 0, limit = 250 }: Record<string, number> = {}) => {
    const call = (roll: number) => {
      const [, day, time] = /<action-date>(\d+)-Jan-2025<.*?time-etz="([\d:]+)"/s.exec(FILES[roll])!
      return { congress: 119, sessionNumber: 1, rollCallNumber: roll, startDate: `2025-01-${day.padStart(2, '0')}T${time}:00-05:00`, voteQuestion: /<vote-question>([^<]*)</.exec(FILES[roll])![1] }
    }
    if (endpoint === '/house-vote/119') return { houseRollCallVotes: [call(2), call(7)].slice(offset) }
    const [, roll, members] = /^\/house-vote\/119\/1\/(\d+)(\/members)?$/.exec(endpoint) ?? []
    if (members) {
      const all = official(Number(roll))
      return { houseRollCallVoteMemberVotes: { results: all.slice(offset, offset + limit) }, pagination: { count: all.length, ...(offset + limit < all.length ? { next: endpoint } : {}) } }
    }
    if (roll) return { houseRollCallVote: call(Number(roll)) }
    throw new Error(`Congress API error: 404 Not Found for ${endpoint}`)
  },
}))

import { getMemberPage, getRollCallPage } from '../../api/_lib/pages.js'
import { renderMarkdown } from '../../api/_lib/markdown.js'
import { renderPage } from '../../api/_lib/renderPage.js'
import { computeMemberStats } from '../../etl/computeStats'
import { extractRecentVotes } from '../../etl/extractHouseVotes'
import { transformVoteData } from '../../etl/transform'

const config = { congressApiKey: 'k', supabaseUrl: 'https://x.supabase.co', supabaseServiceKey: 's', daysBack: 7, maxVotesPerRun: 100, dryRun: false } as never
const ADAMS = 'A000370'

type Row = { politician_id: string; roll_call_id: string | null; position: string; candidate?: string | null; voted_at: string }
type Totals = { politician_id: string; congress: number; total_votes: number; nay_count: number; not_voting_count: number }
let data: ReturnType<typeof transformVoteData>
let failed: string[]

/** The member totals the nightly run writes for these rows. */
async function totalsOf(rows: Row[]): Promise<Totals[]> {
  let written: Totals[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const table = new URL(input).pathname.split('/').at(-1)
    if (init.method !== 'POST') return Response.json(table === 'votes' ? rows : [...data.politicians.values()])
    if (table === 'member_stats') written = [...written, ...JSON.parse(String(init.body))]
    return new Response(null, { status: 201 })
  })
  expect((await computeMemberStats(config, 119)).errors).toEqual([])
  return written
}

beforeAll(async () => {
  vi.stubGlobal('fetch', async (url: string) => (String(url) === 'https://clerk.house.gov/evs/2025/roll002.xml' ? new Response(FILES[2]) : new Response('', { status: 404 })))
  const report = { skippedForTime: 0, cutShort: [], failed: [] as string[] }
  data = transformVoteData(await extractRecentVotes(config, new Date('2025-01-10T12:00:00Z'), Number.POSITIVE_INFINITY, report), config)
  failed = report.failed
})
afterAll(() => { vi.unstubAllGlobals() })

const stored = (rollCallId: string) => new Map(data.votes.filter((v) => v.roll_call_id === rollCallId).map((v) => [v.politician_id, v.candidate ?? v.position]))
const published = (roll: number) => new Map(official(roll).map((m) => [m.bioguideID, m.voteCast]))

describe('the nightly import', () => {
  it('stores the name each of the 434 members called out, and nobody as absent', () => {
    expect([data.refused, failed]).toEqual([[], []])
    expect(stored(SPEAKER)).toEqual(published(2))
    expect(tally([...stored(SPEAKER).values()])).toEqual({ 'Johnson (LA)': 218, Jeffries: 215, Emmer: 1 })
    expect(stored(SPEAKER).get(ADAMS)).toBe('Jeffries')
  })

  it('stores an ordinary vote exactly as before', () => {
    expect(stored(ORDINARY)).toEqual(published(7))
    expect(tally([...stored(ORDINARY).values()])).toEqual({ Yea: 243, Nay: 140, Present: 1, 'Not Voting': 50 })
  })

  it('counts a missed vote only for the 50 members who missed the ordinary one', async () => {
    const totals = await totalsOf(data.votes)
    expect(totals).toHaveLength(434)
    const missed = totals.filter((t) => t.not_voting_count > 0)
    expect(missed.map((t) => t.politician_id).sort()).toEqual(official(7).filter((m) => m.voteCast === 'Not Voting').map((m) => m.bioguideID).sort())
    expect(missed.every((t) => t.not_voting_count === 1)).toBe(true)
    expect(totals.find((t) => t.politician_id === ADAMS)).toMatchObject({ total_votes: 2, nay_count: 1, not_voting_count: 0 })
  })
})

describe.each([
  ['with the names', (rows: Row[]) => rows, { 'Johnson (LA)': 218, Jeffries: 215, Emmer: 1 }, 'Johnson (LA) elected'],
  // As production had it in December 2026: every name read as "Not Voting".
  ['before the names were put back', (rows: Row[]) => rows.map((v) => (v.candidate ? { ...v, position: 'Not Voting', candidate: null } : v)), {}, 'Members voted for a person by name.'],
])('the pages, %s', (_when, asStored, answers, words) => {
  let rows: Row[]
  beforeAll(() => { rows = asStored(data.votes) })
  beforeEach(async () => {
    db.reset()
    const politicians = [...data.politicians.values()]
    const politician = new Map(politicians.map((p) => [p.id, p]))
    db.responses.politicians = tableOf(politicians)
    db.responses.roll_calls = tableOf([...data.rollCalls.values()])
    db.responses.votes = tableOf(rows.map((v) => ({ ...v, politicians: politician.get(v.politician_id) })))
    db.responses.member_stats = tableOf(await totalsOf(rows))
  })
  const read = (html: string) => new DOMParser().parseFromString(html, 'text/html')
  const listed = (doc: Document) => tally([...doc.querySelectorAll('.rc-list .rc-position')].map((n) => n.textContent ?? ''))

  it('show nobody who named somebody as not voting, and link the Clerk', async () => {
    const page = await getRollCallPage(SPEAKER)
    const doc = read(renderPage(shell, page))
    expect(listed(doc)).toEqual(answers)
    expect(doc.body.textContent).toContain(words)
    expect(doc.querySelector('a[href="https://clerk.house.gov/Votes/20252"]')).not.toBeNull()
    expect(renderMarkdown(page)).not.toMatch(/not voting|did not vote/i)
  })

  it('still show who missed the ordinary vote', async () => {
    const page = await getRollCallPage(ORDINARY)
    expect(page.tally).toEqual({ yea: 243, nay: 140, present: 1, notVoting: 50 })
    expect(listed(read(renderPage(shell, page)))).toEqual({ Yes: 243, No: 140, Present: 1, 'Not voting': 50 })
  })

  it('give Alma Adams no missed vote', async () => {
    const page = await getMemberPage(ADAMS)
    expect(page.stats.not_voting_count).toBe(0)
    expect(read(renderPage(shell, page)).body.textContent).toMatch(/0 yes, 1 no, 0 present, 0 not voting/)
    expect(page.votes.map((v: Row) => v.position)).not.toContain('Not Voting')
  })
})
