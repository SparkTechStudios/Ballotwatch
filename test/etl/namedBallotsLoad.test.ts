// @vitest-environment node
// Value: protects=a stored election of the Speaker: whole or absent, and never two readings mixed;
//   fails_when=the import adds rows to a ballot that is there already, or a failed row leaves the rest behind;
//   why_new=who was elected is counted from these rows; seam=the real supabase-js client on a real Postgres (speakerDatabase.ts)
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { loadToSupabase } from '../../etl/load'
import { transformVoteData } from '../../etl/transform'
import { logger } from '../../etl/utils'
import { DATABASE_START, MIGRATION, openDatabase, postgrest, query, resetTables, type Sent } from './speakerDatabase'
import { rollCall } from './speakerRollCall'

const config = { congressApiKey: 'k', supabaseUrl: 'https://x.supabase.co', supabaseServiceKey: 's', daysBack: 7, dryRun: false } as never
const ID = 'house-118-1-2'
const ANSWERS = Array.from({ length: 434 }, (_, i) => (i % 2 ? 'Jeffries' : i === 0 ? 'Present' : 'McCarthy'))

let db: PGlite
let sent: Sent[] = []
let officialResults: Map<string, string> | undefined
let beforeWrite: (() => Promise<unknown>) | null = null
let rollCallsFail = false
beforeAll(async () => {
  db = await openDatabase()
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
    if (beforeWrite && args[1]?.method === 'POST' && /\/votes\b/.test(String(args[0]))) await beforeWrite()
    if (rollCallsFail && args[1]?.method === 'POST' && /\/roll_calls\b/.test(String(args[0]))) return Response.json({ code: '57014', message: 'statement timeout' }, { status: 500 })
    return postgrest(db, sent)(...args)
  })
  for (const level of ['error', 'warn', 'info'] as const) vi.spyOn(logger, level).mockImplementation(() => {})
}, DATABASE_START)
afterAll(async () => { vi.unstubAllGlobals(); vi.restoreAllMocks(); await db.close() })
beforeEach(async () => { await resetTables(db); await db.exec(MIGRATION); sent = []; beforeWrite = null; rollCallsFail = false; officialResults = undefined; vi.mocked(logger.warn).mockClear() })

const load = async (...calls: any[]) => {
  sent = []
  const result = await loadToSupabase({ ...transformVoteData(calls, config), officialResults }, config)
  return { result, writes: sent.filter((s) => s.table === 'votes' && s.method === 'POST').map((s) => s.rows) }
}
const stored = () => query(db, `SELECT politician_id, position, candidate FROM votes WHERE roll_call_id = '${ID}' ORDER BY politician_id`)

it('saves each ballot in one statement, and names the column only there', async () => {
  const { result, writes } = await load(rollCall(2, ANSWERS), rollCall(3, Array(250).fill('Yea'), { question: 'On Passage' }))
  expect(result.errors).toEqual([])
  expect(writes.map((rows) => rows.length)).toEqual([100, 100, 50, 434])
  expect(writes[0].some((r) => 'candidate' in r)).toBe(false)
  expect((await stored()).map((r) => r.candidate ?? r.position)).toEqual(ANSWERS)
})

it('saves the official word beside a ballot without a warning, and the ballot as it was read', async () => {
  officialResults = new Map([[ID, 'Elected Speaker Name'], ['house-118-1-3', 'Passed'], ['house-118-1-99', 'Passed']])
  const { result } = await load(rollCall(2, ANSWERS), rollCall(3, Array(434).fill('Yea'), { question: 'On Passage' }))
  expect(result.errors).toEqual([])
  expect(await query(db, 'SELECT id, official_result FROM roll_calls ORDER BY id')).toEqual([{ id: ID, official_result: 'Elected Speaker Name' }, { id: 'house-118-1-3', official_result: 'Passed' }])
  expect((await stored()).map((r) => r.candidate ?? r.position)).toEqual(ANSWERS)
  expect(vi.mocked(logger.warn).mock.calls).toEqual([])
})

// PostgREST writes null for a column that another row of the same request has.
it('keeps what a vote was about when a later run does not know it, whatever is loaded beside it', async () => {
  await load(rollCall(2, ANSWERS), rollCall(3, ['Yea'], { question: 'On Passage' }))
  await load(rollCall(2, ANSWERS), rollCall(3, ['Yea'], { question: '' }), rollCall(4, ['Yea'], { question: 'On the Motion to Adjourn' }))
  expect((await query(db, 'SELECT question FROM roll_calls ORDER BY id')).slice(1).map((r) => r.question)).toEqual(['On Passage', 'On the Motion to Adjourn'])
})

it('writes nothing when the next run reads the same ballot', async () => {
  await load(rollCall(2, ANSWERS))
  const { result, writes } = await load(rollCall(2, ANSWERS))
  expect(result.errors).toEqual([])
  expect(writes).toEqual([])
})

it.each([
  ['is stored as "Not Voting", as everything before names were kept', `INSERT INTO votes (politician_id, roll_call_id, position, voted_at, source_url) SELECT id, '${ID}', 'Not Voting', '2023-01-03', 'u' FROM politicians`, '434 rows are stored already and 0 of them match'],
  ['has one other name', `INSERT INTO votes (politician_id, roll_call_id, position, candidate, voted_at, source_url) SELECT id, '${ID}', 'Candidate', 'Emmer', '2023-01-03', 'u' FROM politicians LIMIT 1`, '1 rows are stored already and 0 of them match'],
])('adds nothing to a ballot that %s, and says so', async (_name, change, why) => {
  await load(rollCall(3, Array(434).fill('Yea'), { question: 'On Passage' })) // the members
  await db.exec(change)
  const before = await stored()
  const { result, writes } = await load(rollCall(2, ANSWERS))
  expect(result.errors).toEqual([expect.stringContaining(why)])
  expect(result.errors[0]).toContain(`npx tsx --env-file=.env etl/repairSpeakerBallots.ts ${ID}`)
  expect(writes).toEqual([])
  expect(await stored()).toEqual(before)
})

it('leaves nothing behind when one row fails', async () => {
  await db.exec(`CREATE FUNCTION stop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.politician_id = 'T100300' THEN RAISE EXCEPTION 'connection lost'; END IF; RETURN NEW; END $$;
    CREATE TRIGGER stop BEFORE INSERT ON votes FOR EACH ROW EXECUTE FUNCTION stop();`)
  const { result } = await load(rollCall(2, ANSWERS))
  expect(result.errors).toEqual(['Votes upsert error: connection lost'])
  expect(await stored()).toEqual([])
})

it('saves no ballot whose roll call could not be saved, and both on the next run', async () => {
  const calls = [rollCall(2, ANSWERS), rollCall(3, Array(434).fill('Yea'), { question: 'On Passage' })]
  rollCallsFail = true
  const { result } = await load(...calls)
  expect(result.errors).toEqual(['Roll calls upsert error: statement timeout', `Votes: ${ID} was not saved, because its roll call was not`])
  expect(await stored()).toEqual([])
  expect(await query(db, 'SELECT DISTINCT roll_call_id FROM votes')).toEqual([{ roll_call_id: 'house-118-1-3' }]) // other votes load as before
  rollCallsFail = false
  expect((await load(...calls)).result.errors).toEqual([])
  expect((await stored()).map((r) => r.candidate ?? r.position)).toEqual(ANSWERS)
  expect(await query(db, 'SELECT id FROM roll_calls ORDER BY id')).toEqual([{ id: ID }, { id: 'house-118-1-3' }])
})

it('adds nothing when another run saves a row between the look and the write', async () => {
  const other = `INSERT INTO votes (politician_id, roll_call_id, position, candidate, voted_at, source_url) VALUES ('T100001', '${ID}', 'Candidate', 'Emmer', '2023-01-03', 'u')`
  beforeWrite = () => db.exec(other)
  const { result, writes } = await load(rollCall(2, ANSWERS))
  expect(writes).toHaveLength(1)
  expect(result.errors).toEqual([expect.stringContaining('duplicate key value violates unique constraint')])
  expect(await stored()).toEqual([{ politician_id: 'T100001', position: 'Candidate', candidate: 'Emmer' }])
})
