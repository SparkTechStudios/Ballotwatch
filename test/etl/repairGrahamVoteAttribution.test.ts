// Value: protects=both senators' voting records in the live database;
//   fails_when=the repair touches a vote cast after the handoff, a row it was not told to expect, or two copies that disagree;
//   why_new=the first run used a wrong handoff date and left 28 votes behind; seam=the database's REST interface
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Row = { id: number; politician_id: string; roll_call_id: string; position: string; voted_at: string }
const LINDSEY = 'G000359', DARLINE = 'G000608'
const row = (id: number, politician_id: string, roll: number, voted_at: string, position = 'Yea'): Row =>
  ({ id, politician_id, roll_call_id: `senate-119-2-${roll}`, position, voted_at })

let rows: Row[], writes: string[], log: string
const argv = process.argv

async function run(...flags: string[]) {
  process.argv = ['node', 'repair', ...flags]
  vi.resetModules()
  await import('../../etl/repairGrahamVoteAttribution')
  await vi.waitFor(() => expect(log).toMatch(/Done\.|Dry run|ABORT/))
  await new Promise((r) => setTimeout(r, 5))
}

beforeEach(() => {
  rows = [
    row(1, LINDSEY, 192, '2026-06-24'), row(2, DARLINE, 192, '2026-06-24'),
    row(3, LINDSEY, 165, '2026-06-08', 'Not Voting'), row(4, DARLINE, 165, '2026-06-08', 'Not Voting'),
    row(5, DARLINE, 195, '2026-07-14'),
  ]
  writes = []; log = ''
  vi.stubEnv('VITE_SUPABASE_URL', 'https://db.test'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key')
  for (const kind of ['log', 'error'] as const) vi.spyOn(console, kind).mockImplementation((...a) => { log += a.join(' ') + '\n' })
  vi.spyOn(process.stdout, 'write').mockReturnValue(true)
  // The first exit stops the script; the second is its own error handler.
  vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    .mockImplementationOnce((() => { throw new Error('exit') }) as never)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    if (init.method === 'DELETE') {
      writes.push(url)
      const ids = url.match(/in\.\(([^)]*)\)/)![1].split(',').map(Number)
      rows = rows.filter((r) => !ids.includes(r.id))
      return new Response(null, { status: 204 })
    }
    if (init.method) writes.push(`${init.method} ${url}`)
    const id = url.match(/politician_id=eq\.(\w+)/)?.[1]
    return Response.json(rows.filter((r) => r.politician_id === id))
  }))
})
afterEach(() => { process.argv = argv; vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('the June 2026 Graham votes', () => {
  it('removes only the copies dated on or before the last vote the Senate names Lindsey Graham on', async () => {
    await run('--execute', '--expect', '2')
    expect(rows.map((r) => r.id)).toEqual([1, 3, 5])
    expect(writes).toEqual(['https://db.test/rest/v1/votes?id=in.(2,4)'])
    expect(log).toContain('"position":"Not Voting"') // the backup in the log
  })

  it.each([[['--execute']], [['--execute', '--expect', '28']], [[]]])('changes nothing with %j', async (flags) => {
    await run(...flags)
    expect(writes).toEqual([])
    expect(rows).toHaveLength(5)
  })

  it('changes nothing when the two copies disagree', async () => {
    rows[1].position = 'Nay'
    await run('--execute', '--expect', '2')
    expect(log).toContain('ABORT: the two senators disagree')
    expect(writes).toEqual([])
  })
})
