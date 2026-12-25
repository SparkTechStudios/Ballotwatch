// @vitest-environment node
// The one-off deletion of the long explanations guessed from a title, on a real
// Postgres behind the real supabase-js client: whole rows are saved first, only
// the old model and version go, all in one statement, and nothing when a number
// is off.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteTitleExplanations, EXPECTED, OLD, restoreTitleExplanations } from '../../etl/deleteTitleExplanations'
import { EXPLAINER_MODEL, EXPLAINER_PROMPT_VERSION } from '../../shared/billExplainer.js'
import { DATABASE_START, openDatabase, postgrest, query, type Sent } from './speakerDatabase'

// The live table on December 25, 2026 (migrations 005 and 20261022120000).
const TABLE = `
  CREATE TABLE bill_explanations (
    bill_key TEXT NOT NULL, model TEXT NOT NULL, prompt_version INTEGER NOT NULL, bill_title TEXT, explanation TEXT NOT NULL, paragraphs JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(), key_points JSONB, source_kind TEXT, source_label TEXT, source_date TIMESTAMPTZ, source_url TEXT, generated_by TEXT,
    PRIMARY KEY (bill_key, model, prompt_version));`
const NOW = new Date('2026-12-28T15:00:00.123Z')
const isOld = (r: any) => r.model === OLD.model && r.prompt_version === OLD.prompt_version

describe('deleting the explanations guessed from a title', () => {
  let db: PGlite
  let folder: string
  let sent: Sent[]
  /** Runs before a request reaches the database. */
  let before: (method: string) => Promise<void> | void
  beforeAll(async () => { db = await openDatabase(); await db.exec(TABLE) }, DATABASE_START)
  afterAll(() => db.close())
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'title-explanations-'))
    before = () => {}
    await fill(EXPECTED)
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  // Old guesses; explanations from the text for some of the same bills; official summaries,
  // which name no source either and are older here, so only the model tells them apart.
  const fill = (guesses: number) => db.exec(`
    TRUNCATE bill_explanations;
    INSERT INTO bill_explanations (bill_key, model, prompt_version, bill_title, explanation, paragraphs, created_at)
      SELECT '119-hr-' || n, 'gpt-4o-mini', 2, CASE WHEN n % 50 > 0 THEN 'Act "' || n || '"' END, 'The title suggests ' || n || E'.\\nIt’s a guess.',
        jsonb_build_array('The title suggests ' || n, 'A second paragraph.'), timestamptz '2026-05-15 09:59:02.757005+00' + n * interval '1 minute 1 microsecond'
      FROM generate_series(1, ${guesses}) n;
    INSERT INTO bill_explanations (bill_key, model, prompt_version, bill_title, explanation, paragraphs, source_kind, source_label, generated_by)
      SELECT '119-hr-' || n, '${EXPLAINER_MODEL}', ${EXPLAINER_PROMPT_VERSION}, 'Act', 'This bill would ' || n, '["From the text."]', 'bill-text', 'Introduced in House', 'prewarm' FROM generate_series(1, 300) n;
    INSERT INTO bill_explanations (bill_key, model, prompt_version, explanation, paragraphs, created_at) SELECT '107-hr-' || n, 'official-crs', 1, 'Official.', '["Official."]', '2026-05-01' FROM generate_series(1, 68) n;`)
  const table = () => query(db, 'SELECT *, created_at::text AS created FROM bill_explanations ORDER BY bill_key, model')
  const files = () => readdirSync(folder)
  const client = () => {
    sent = []
    const answer = postgrest(db, sent)
    return createClient('https://x.supabase.co', 'k', {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: async (input, init) => { await before(init?.method ?? 'GET'); return answer(input, init) } },
    })
  }
  const writes = () => sent.filter((s) => !['GET', 'HEAD'].includes(s.method))
  const run = async (write: boolean, now = NOW) => {
    const log: string[] = []
    const code = await deleteTitleExplanations({ db: client(), write, folder, now, log: (l) => log.push(l) })
    return { code, text: log.join('\n') }
  }
  const restore = async (write: boolean, file = join(folder, files()[0])) => {
    const log: string[] = []
    const code = await restoreTitleExplanations({ db: client(), write, file, log: (l) => log.push(l) })
    return { code, text: log.join('\n') }
  }

  it('never means the explanations the site shows', () => {
    expect([OLD.model, OLD.prompt_version]).not.toEqual([EXPLAINER_MODEL, EXPLAINER_PROMPT_VERSION])
  })

  it('is a look unless told otherwise', async () => {
    const was = await table()
    const { code, text } = await run(false)
    expect(code).toBe(0)
    expect(text).toContain('9394 explanations were guessed from a title')
    expect(text).toContain('This was a look. Nothing was written.')
    expect(writes()).toEqual([])
    expect(files()).toEqual([])
    expect(await table()).toEqual(was)
  })

  it('saves whole rows, deletes them in one statement and nothing else, and the way back brings every one back', async () => {
    const was = await table()
    const { code, text } = await run(true)
    expect(text).toContain('Deleted 9394 explanations.\nDone')
    expect(code).toBe(0)
    expect(writes()).toEqual([{ method: 'DELETE', table: 'bill_explanations', rows: [] }])
    expect(files()).toEqual(['title-explanations-backup-2026-12-28T15-00-00-123Z.json'])
    expect(await table()).toEqual(was.filter((r) => !isOld(r)))

    expect(await run(true)).toEqual({ code: 0, text: 'Nothing to do: no explanation guessed from a title is left. Nothing was written.' })
    expect(writes()).toEqual([])
    expect(files()).toHaveLength(1)

    expect((await restore(false)).text).toContain('9394 explanations in the file. 9394 of them are not in the table now.\nThis was a look.')
    expect(writes()).toEqual([])
    expect(await restore(true)).toMatchObject({ code: 0, text: expect.stringContaining('Put back 9394 explanations.') })
    expect(await table()).toEqual(was) // every column, the time to the microsecond
    expect(await restore(true)).toMatchObject({ code: 0, text: expect.stringContaining('Nothing to do.') })
  })

  it.each([1, EXPECTED - 1, EXPECTED + 1])('refuses %i, a number that cannot be right', async (guesses) => {
    await fill(guesses)
    const { code, text } = await run(true)
    expect(code).toBe(1)
    expect(text).toContain(`REFUSED: read ${guesses} and counted ${guesses}, but there were 9394`)
    expect(writes()).toEqual([])
    expect(files()).toEqual([])
  })

  it('leaves a row that was written meanwhile, because it is not in the file, and says so', async () => {
    before = async (method) => {
      if (method === 'DELETE') await db.exec(`INSERT INTO bill_explanations (bill_key, model, prompt_version, explanation, paragraphs) VALUES ('120-hr-1', 'gpt-4o-mini', 2, 'New.', '[]')`)
    }
    const { code, text } = await run(true)
    expect(code).toBe(1)
    expect(text).toContain('Deleted 9394 explanations.\n1 are still there, and 9394 are in the file.')
    expect((await table()).filter(isOld).map((r) => r.bill_key)).toEqual(['120-hr-1'])
  })

  it('deletes nothing without a copy, and nothing when the statement fails', async () => {
    writeFileSync(join(folder, 'title-explanations-backup-2026-12-28T15-00-00-123Z.json'), 'an earlier copy')
    await expect(run(true)).rejects.toThrow('EEXIST')
    expect(writes()).toEqual([])

    await db.exec(`CREATE FUNCTION refuse() RETURNS TRIGGER AS $$ BEGIN IF OLD.bill_key = '119-hr-999' THEN RAISE EXCEPTION 'canceling statement due to statement timeout'; END IF; RETURN OLD; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse BEFORE DELETE ON bill_explanations FOR EACH ROW EXECUTE FUNCTION refuse();`)
    try {
      const was = await table()
      const { code, text } = await run(true, new Date('2026-12-28T15:05:00.000Z'))
      expect(code).toBe(1)
      expect(text).toContain('STOPPED: canceling statement due to statement timeout.')
      expect(await table()).toEqual(was)
    } finally {
      await db.exec('DROP FUNCTION refuse CASCADE')
    }
  })

  it('puts back only what is missing, and nothing from a file it did not save', async () => {
    await run(true)
    await db.exec(`INSERT INTO bill_explanations (bill_key, model, prompt_version, explanation, paragraphs) VALUES ('119-hr-1', 'gpt-4o-mini', 2, 'Something newer.', '[]')`)
    expect(await restore(true)).toMatchObject({ code: 0, text: expect.stringContaining('Put back 9393 explanations.') })
    expect((await table()).find((r) => isOld(r) && r.bill_key === '119-hr-1').explanation).toBe('Something newer.')

    const file = join(folder, 'other.json')
    for (const content of ['{}', JSON.stringify({ explanations: [{ bill_key: '119-hr-1', model: EXPLAINER_MODEL, prompt_version: EXPLAINER_PROMPT_VERSION, explanation: 'x', source_kind: 'bill-text' }] })]) {
      writeFileSync(file, content)
      await expect(restore(true, file)).rejects.toThrow('is not a copy this script saved')
    }
  })
})
