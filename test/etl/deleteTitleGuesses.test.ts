// @vitest-environment node
// The one-off deletion of what AI guessed from titles, on a real Postgres behind
// the real supabase-js client: the SQL deletes what the copy holds, to the letter,
// or nothing, and the way back says when somebody else has written since.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { parseArgs, restoreGuesses, saveGuesses } from '../../etl/deleteTitleGuesses'
import { EXPLAINER_MODEL, EXPLAINER_PROMPT_VERSION } from '../../shared/billExplainer.js'
import { DATABASE_START, openDatabase, postgrest, query, type Sent } from './speakerDatabase'

// The live tables on December 25, 2026, and the trigger on bills.
const TABLES = `
  CREATE FUNCTION update_updated_at_column() RETURNS TRIGGER AS $$ BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END; $$ LANGUAGE plpgsql;
  CREATE TABLE bills (id TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT, crs_summary TEXT, source_url TEXT NOT NULL, updated_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TRIGGER update_bills_updated_at BEFORE UPDATE ON bills FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
  CREATE TABLE bill_explanations (
    bill_key TEXT NOT NULL, model TEXT NOT NULL, prompt_version INTEGER NOT NULL, bill_title TEXT, explanation TEXT NOT NULL, paragraphs JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(), key_points JSONB, source_kind TEXT, source_label TEXT, source_date TIMESTAMPTZ, source_url TEXT, generated_by TEXT,
    PRIMARY KEY (bill_key, model, prompt_version));`
const NOW = new Date('2026-12-28T15:00:00.123Z')
const N = 1203 // more than one page

// Quotes, line breaks, an accent and an emoji: the copy and the table must hash the same.
const TEXT = `E'This aims to do "' || n || E'",\\nit''s a guess: caf\\u00e9 \\U0001F3DB.'`
const FILL = `
  TRUNCATE bills, bill_explanations;
  INSERT INTO bills (id, title, summary, crs_summary, source_url)
    SELECT (CASE WHEN n % 4 = 0 THEN 107 ELSE 119 END) || '-hr-' || n, 'Act ' || n, CASE WHEN n <= ${N} THEN ${TEXT} END, CASE WHEN n % 3 = 0 THEN 'Official ' || n END, 'https://www.congress.gov/' || n
    FROM generate_series(1, ${N + 40}) n;
  INSERT INTO bill_explanations (bill_key, model, prompt_version, bill_title, explanation, paragraphs, created_at)
    SELECT '119-hr-' || n, 'gpt-4o-mini', 2, CASE WHEN n % 50 > 0 THEN 'Act ' || n END, ${TEXT}, CASE WHEN n % 7 > 0 THEN jsonb_build_array(${TEXT}, 'More.') ELSE '[]' END,
      timestamptz '2026-05-15 09:59:02.757005+00' + n * interval '1 minute 1 microsecond'
    FROM generate_series(1, ${N}) n;
  INSERT INTO bill_explanations (bill_key, model, prompt_version, bill_title, explanation, paragraphs, source_kind, source_label, generated_by)
    SELECT '119-hr-' || n, '${EXPLAINER_MODEL}', ${EXPLAINER_PROMPT_VERSION}, 'Act', 'This bill would ' || n, '["From the text."]', 'bill-text', 'Introduced in House', 'prewarm' FROM generate_series(1, 30) n;
  INSERT INTO bill_explanations (bill_key, model, prompt_version, explanation, paragraphs) SELECT '107-hr-' || n, 'official-crs', 1, 'Official.', '["Official."]' FROM generate_series(1, 6) n;`

describe.each([
  { name: 'summaries', table: 'bills', key: 'id', isGuess: (r: any) => r.summary !== null, gone: (r: any) => ({ ...r, summary: null }), text: 'summary' },
  { name: 'explanations', table: 'bill_explanations', key: 'bill_key', isGuess: (r: any) => r.model === 'gpt-4o-mini', gone: () => null, text: 'explanation' },
])('deleting the $name guessed from a title', ({ name, table, key, isGuess, gone, text }) => {
  let db: PGlite
  let folder: string
  let sent: Sent[]
  beforeAll(async () => { db = await openDatabase(); await db.exec(TABLES) }, DATABASE_START)
  afterAll(() => db.close())
  beforeEach(async () => { folder = mkdtempSync(join(tmpdir(), 'title-guesses-')); await db.exec(FILL) })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  /** Everything but the time of the last change, which the trigger moves. */
  const rows = async () => (await query(db, `SELECT * FROM ${table} ORDER BY 1, 2`)).map(({ updated_at, ...row }) => row)
  const guesses = async () => (await rows()).filter(isGuess)
  const client = () => { sent = []; return createClient('https://x.supabase.co', 'k', { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: postgrest(db, sent) } }) }
  const writes = () => sent.filter((s) => !['GET', 'HEAD'].includes(s.method))
  const said = async (run: (log: (line: string) => void) => Promise<number>) => { const log: string[] = []; const code = await run((l) => log.push(l)); return { code, text: log.join('\n') } }
  const save = (expect: number, now = NOW) => said((log) => saveGuesses({ db: client(), name, folder, expect, now, log }))
  const file = (ending: string) => join(folder, readdirSync(folder).find((f) => f.endsWith(ending))!)
  const sql = () => readFileSync(file('.sql'), 'utf8')
  const restore = (write: boolean, copy = file('.json')) => said((log) => restoreGuesses({ db: client(), name, file: copy, write, log }))

  it('only looks unless a folder is named, and saves no number that was not expected', async () => {
    const look = await said((log) => saveGuesses({ db: client(), name, log }))
    expect(look).toMatchObject({ code: 0, text: expect.stringContaining(`${N} ${name} guessed from a title.`) })
    expect(await save(N - 1)).toMatchObject({ code: 1, text: expect.stringContaining(`REFUSED: ${N - 1} were expected. Find out why there are ${N}`) })
    expect(readdirSync(folder)).toEqual([])
  })

  it('writes a copy and the SQL, which deletes every guess and nothing else, and the way back restores each', async () => {
    const was = await rows()
    expect((await save(N)).code).toBe(0)
    expect(writes()).toEqual([])
    expect(await rows()).toEqual(was)
    expect(readdirSync(folder)).toEqual([`title-${name}-2026-12-28T15-00-00-123Z.json`, `title-${name}-2026-12-28T15-00-00-123Z.sql`])

    await db.exec(sql())
    expect(await rows()).toEqual(was.map((r) => (isGuess(r) ? gone(r) : r)).filter(Boolean))
    // A second time there is nothing the copy could stand for.
    await expect(db.exec(sql())).rejects.toThrow('Nothing was deleted. In the table: none')

    expect(await restore(false)).toMatchObject({ code: 0, text: expect.stringContaining(`${N} in the copy, ${N} of them not in the table.\nThis was a look.`) })
    expect(writes()).toEqual([])
    expect(await restore(true)).toMatchObject({ code: 0, text: expect.stringContaining(`Put back ${N}.`) })
    expect(await rows()).toEqual(was)
    expect(await restore(true)).toMatchObject({ code: 0, text: expect.stringContaining('Put back 0.') })
  })

  // What a copy does not hold must not go: one letter, one more row, one row less.
  it.each([
    ['a text was changed', () => `UPDATE ${table} SET ${text} = ${text} || '!' WHERE ${key} = '119-hr-7'${name === 'explanations' ? " AND model = 'gpt-4o-mini'" : ''}`],
    ['one was added', () => (name === 'summaries' ? `UPDATE bills SET summary = 'New.' WHERE id = '119-hr-${N + 2}'` : `INSERT INTO bill_explanations (bill_key, model, prompt_version, explanation, paragraphs) VALUES ('119-hr-9999', 'gpt-4o-mini', 2, 'New.', '[]')`)],
    ['one went away', () => (name === 'summaries' ? `UPDATE bills SET summary = NULL WHERE id = '119-hr-7'` : `DELETE FROM bill_explanations WHERE bill_key = '119-hr-7' AND model = 'gpt-4o-mini'`)],
    ['a paragraph or a second text changed', () => (name === 'summaries' ? `UPDATE bills SET summary = upper(summary) WHERE id = '107-hr-8'` : `UPDATE bill_explanations SET paragraphs = '["Other."]' WHERE bill_key = '119-hr-8' AND model = 'gpt-4o-mini'`)],
    ['a source was added', () => (name === 'summaries' ? `UPDATE bills SET summary = '' WHERE id = '119-hr-9'` : `UPDATE bill_explanations SET source_kind = 'bill-text' WHERE bill_key = '119-hr-9' AND model = 'gpt-4o-mini'`)],
  ])('deletes nothing when %s after the copy', async (_what, change) => {
    await save(N)
    await db.exec(change())
    const was = await rows()
    await expect(db.exec(sql())).rejects.toThrow('The table does not hold what the copy holds. Nothing was deleted.')
    expect(await rows()).toEqual(was)
  })

  it('leaves a newer text alone on the way back, and says so', async () => {
    await save(N)
    await db.exec(sql())
    await db.exec(name === 'summaries' ? `UPDATE bills SET summary = 'Newer.' WHERE id = '119-hr-7'` : `INSERT INTO bill_explanations (bill_key, model, prompt_version, explanation, paragraphs) VALUES ('119-hr-7', 'gpt-4o-mini', 2, 'Newer.', '[]')`)
    const { code, text: words } = await restore(true)
    expect(code).toBe(1)
    expect(words).toContain(`Put back ${N - 1}.\n1 have another text in the table, which was left alone: 119-hr-7`)
    expect((await guesses()).find((r) => r[key] === '119-hr-7')[text]).toBe('Newer.')
  })

  it('writes over no file, and restores from no other file', async () => {
    writeFileSync(join(folder, `title-${name}-2026-12-28T15-00-00-123Z.json`), 'an earlier copy')
    await expect(save(N)).rejects.toThrow('EEXIST')
    expect(readdirSync(folder)).toHaveLength(1)
    for (const content of ['{}', '{"rows":[]}', JSON.stringify({ rows: [{ bill_key: '119-hr-1', id: '119-hr-1', model: EXPLAINER_MODEL, explanation: 'x', paragraphs: [] }] })]) {
      writeFileSync(file('.json'), content)
      await expect(restore(true)).rejects.toThrow('is not a copy of these that this script saved')
    }
  })
})

describe('the command line of deleteTitleGuesses', () => {
  it('reads what it knows', () => {
    expect(parseArgs(['summaries'])).toEqual({ name: 'summaries', write: false })
    expect(parseArgs(['explanations', '--save', 'x', '--expect', '9394'])).toEqual({ name: 'explanations', folder: 'x', expect: 9394, write: false })
    expect(parseArgs(['summaries', '--restore', 'a.json', '--write'])).toEqual({ name: 'summaries', file: 'a.json', write: true })
  })

  it.each([
    [[]], [['--write']], [['everything']], [['summaries', '--write']], [['summaries', '--save', 'x']], [['summaries', '--save', '--expect', '2']], [['summaries', '--restore']],
    [['summaries', '--save', 'x', '--expect', 'many']], [['summaries', '--save', 'x', '--expect', '2', '--restore', 'a.json']], [['summaries', '--dry-run', 'x']],
  ])('refuses %j', (argv) => {
    expect(() => parseArgs(argv)).toThrow('Nothing was written.')
  })
})
