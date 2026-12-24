import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The votes come back with a bill_index, which is used as a position in the
// list of bills (0 is the first). The question used to number them from 1, so
// every bill could be stored with the next bill's votes.
const db = vi.hoisted(() => ({ votes: {} }))

vi.mock('../../api/_lib/supabase.js', () => {
  const query = () => {
    const q = { rows: [], patch: null }
    const chain = {
      select: () => chain, order: () => chain, limit: () => chain, gte: () => chain,
      insert: (rows) => { q.rows = [].concat(rows).map((row, i) => ({ id: `row-${i}`, ...row })); return chain },
      update: (patch) => { q.patch = patch; return chain },
      eq: (column, id) => { if (q.patch && 'house_yea' in q.patch) db.votes[id] = q.patch.house_yea; return chain },
      single: async () => ({ data: q.rows[0], error: null }),
      then: (done) => done({ data: q.rows, error: null }),
    }
    return chain
  }
  return { supabaseAdmin: { from: query } }
})

const TITLES = ['Clean Water Act', 'Rail Safety Act', 'School Lunch Act']
const YEAS = { 'Clean Water Act': 300, 'Rail Safety Act': 200, 'School Lunch Act': 250 }

// Answers like the model does: reads the number in front of each title.
function answer({ messages, response_format }) {
  const name = response_format?.json_schema?.name || ''
  const asked = messages.at(-1).content
  if (!/votes/.test(name)) {
    if (/Draft a concise bill/.test(asked)) return { bills: TITLES.map((title) => ({ title, provisions: [] })) }
    if (/most pressing issues/.test(asked)) return { issues: TITLES.map((issue) => ({ issue, description: '' })) }
    return 'Summary'
  }
  const votes = TITLES.map((title) => ({
    bill_index: Number(asked.match(new RegExp(`(\\d+): "${title}"`))[1]),
    yea: YEAS[title], nay: 435 - YEAS[title], passed: YEAS[title] >= 218,
  }))
  return { votes }
}

describe('simulated votes', () => {
  beforeEach(() => {
    db.votes = {}
    vi.stubEnv('SIMULATION_API_KEY', 'test-key')
    vi.stubEnv('OPENAI_API_KEY', 'test-openai')
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const content = answer(JSON.parse(init.body))
      return Response.json({ choices: [{ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } }] })
    }))
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

  it('are stored on the bill they were cast on', async () => {
    const { default: handler } = await import('../../api/simulation/run.js')
    await handler(new Request('http://localhost/api/simulation/run', {
      method: 'POST', headers: { Authorization: 'Bearer test-key' },
    }))
    expect(db.votes).toEqual({ 'row-0': 300, 'row-1': 200, 'row-2': 250 })
  })
})
