// @vitest-environment node
// The one-off deletion of the summaries guessed from a title, on a real
// Postgres behind the real supabase-js client: a copy first, the column
// `summary` only, all in one statement, and nothing when a number is off.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { deleteTitleSummaries, EXPECTED, LEFTOVER, parseArgs, restoreTitleSummaries } from '../../etl/deleteTitleSummaries'
import { DATABASE_START, openDatabase, postgrest, query, type Sent } from './speakerDatabase'

// The table and its trigger, as in supabase/schema.sql.
const TABLE = `
  CREATE FUNCTION update_updated_at_column() RETURNS TRIGGER AS $$ BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END; $$ LANGUAGE plpgsql;
  CREATE TABLE bills (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, introduced_at DATE, summary TEXT, crs_summary TEXT, policy_area TEXT, source_url TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW());
  CREATE TRIGGER update_bills_updated_at BEFORE UPDATE ON bills FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();`
const GUESSES = 2443
const NOW = new Date('2026-12-28T15:00:00.123Z')

describe('deleting the summaries guessed from a title', () => {
  let db: PGlite
  let folder: string
  let sent: Sent[]
  /** Runs before a request reaches the database. */
  let before: (method: string, nth: number) => Promise<void> | void
  beforeAll(async () => { db = await openDatabase(); await db.exec(TABLE) }, DATABASE_START)
  afterAll(() => db.close())
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'title-summaries-'))
    before = () => {}
    await fill(GUESSES)
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  // `guesses` bills with one, a third of them with an official summary too, and 40 without.
  const fill = (guesses: number) => db.exec(`
    TRUNCATE bills;
    INSERT INTO bills (id, title, introduced_at, summary, crs_summary, policy_area, source_url, updated_at)
      SELECT (CASE WHEN n % 4 = 0 THEN 107 ELSE 119 END) || '-hr-' || n, 'Act ' || n, '2026-01-02',
        CASE WHEN n <= ${guesses} THEN 'This bill aims to do "' || n || '", going by its title.' END,
        CASE WHEN n % 3 = 0 THEN 'Official ' || n END, 'Health', 'https://www.congress.gov/' || n,
        timestamptz '2026-07-01 09:59:02.757005+00' + n * interval '1 minute 1 microsecond'
      FROM generate_series(1, ${guesses + 40}) n;`)
  const table = () => query(db, 'SELECT * FROM bills ORDER BY id')
  const withGuess = async () => (await query(db, 'SELECT count(*)::int AS n FROM bills WHERE summary IS NOT NULL'))[0].n
  const files = () => readdirSync(folder)
  const client = () => {
    sent = []
    const answer = postgrest(db, sent)
    let nth = 0
    return createClient('https://x.supabase.co', 'k', {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: async (input, init) => { await before(init?.method ?? 'GET', nth++); return answer(input, init) } },
    })
  }
  const writes = () => sent.filter((s) => !['GET', 'HEAD'].includes(s.method))
  const run = async (write: boolean, now = NOW) => {
    const log: string[] = []
    const code = await deleteTitleSummaries({ db: client(), write, folder, now, log: (l) => log.push(l) })
    return { code, text: log.join('\n') }
  }
  const restore = async (write: boolean, file = join(folder, files()[0])) => {
    const log: string[] = []
    const code = await restoreTitleSummaries({ db: client(), write, file, log: (l) => log.push(l) })
    return { code, text: log.join('\n') }
  }

  it('is a look unless told otherwise', async () => {
    const was = await table()
    const { code, text } = await run(false)
    expect(code).toBe(0)
    expect(text).toContain('2443 bills have a summary guessed from the title.')
    expect(text).toContain('By Congress: 119: 1833, 107: 610')
    expect(text).toContain('This was a look. Nothing was written.')
    expect(writes()).toEqual([])
    expect(files()).toEqual([])
    expect(await table()).toEqual(was)
  })

  it('saves every one, then empties `summary` and nothing else, in one statement. A second run finds nothing', async () => {
    const was = await table()
    const { code, text } = await run(true)
    expect(text).toContain('Deleted 2443 summaries.\nDone')
    expect(code).toBe(0)
    expect(writes()).toEqual([{ method: 'PATCH', table: 'bills', rows: [{ summary: null }] }])

    expect(files()).toEqual(['title-summaries-backup-2026-12-28T15-00-00-123Z.json'])
    const { saved_at, bills } = JSON.parse(readFileSync(join(folder, files()[0]), 'utf8'))
    expect(saved_at).toBe(NOW.toISOString())
    expect(bills.map((b: any) => [b.id, b.title, b.summary])).toEqual(was.filter((b) => b.summary).map((b) => [b.id, b.title, b.summary]))

    const is = await table()
    expect(is.map((b) => ({ ...b, updated_at: null }))).toEqual(was.map((b) => ({ ...b, summary: null, updated_at: null })))
    // A bill that had none was not touched at all.
    expect(is.filter((_, i) => !was[i].summary)).toEqual(was.filter((b) => !b.summary))

    const again = await run(true)
    expect(again).toEqual({ code: 0, text: 'Nothing to do: no bill has a summary in the table. Nothing was written.' })
    expect(writes()).toEqual([])
    expect(files()).toHaveLength(1)
  })

  it('leaves a summary that was written meanwhile, because it is not in the file, and deletes it in a second run', async () => {
    before = async (method) => {
      if (method === 'PATCH') await db.exec(`UPDATE bills SET summary = 'A new guess.' WHERE id = '119-hr-1'; UPDATE bills SET summary = 'Another one.' WHERE title = 'Act 2470'`)
    }
    const first = await run(true)
    expect(first.code).toBe(1)
    expect(first.text).toContain('Deleted 2442 summaries.\n2 were written while this ran, and are still there. Run the same command again.')
    expect(await query(db, 'SELECT summary FROM bills WHERE summary IS NOT NULL ORDER BY 1')).toEqual([{ summary: 'A new guess.' }, { summary: 'Another one.' }])

    before = () => {}
    const second = await run(true, new Date('2026-12-28T15:05:00.000Z'))
    expect(second.code).toBe(0)
    expect(await withGuess()).toBe(0)
    expect(JSON.parse(readFileSync(join(folder, files()[1]), 'utf8')).bills.map((b: any) => b.summary).sort()).toEqual(['A new guess.', 'Another one.'])
  })

  it.each([[LEFTOVER, 0], [LEFTOVER + 1, 1], [EXPECTED.least - 1, 1], [EXPECTED.least, 0], [EXPECTED.most, 0], [EXPECTED.most + 1, 1]])('with %i summaries it ends with %i', async (guesses, code) => {
    await fill(guesses)
    const result = await run(true)
    expect(result.code).toBe(code)
    expect(await withGuess()).toBe(code ? guesses : 0)
    expect(files()).toHaveLength(code ? 0 : 1)
    if (code) expect(result.text).toContain(`REFUSED: ${guesses} is not a number that was expected`)
  })

  it('refuses when the table counts more than it read', async () => {
    // The nightly import writes one after the pages were read, before the count.
    before = async (method) => { if (method === 'HEAD') await db.exec(`UPDATE bills SET summary = 'A new guess.' WHERE title = 'Act 2470'`) }
    const { code, text } = await run(true)
    expect(code).toBe(1)
    expect(text).toContain('REFUSED: read 2443 summaries, but the table counts 2444.')
    expect(writes()).toEqual([])
    expect(files()).toEqual([])
  })

  it('deletes nothing without a copy, and nothing when the statement fails', async () => {
    writeFileSync(join(folder, 'title-summaries-backup-2026-12-28T15-00-00-123Z.json'), 'an earlier copy')
    await expect(run(true)).rejects.toThrow('EEXIST')
    expect(writes()).toEqual([])
    expect(readFileSync(join(folder, files()[0]), 'utf8')).toBe('an earlier copy')

    await db.exec(`CREATE FUNCTION refuse() RETURNS TRIGGER AS $$ BEGIN IF NEW.id = '119-hr-999' THEN RAISE EXCEPTION 'canceling statement due to statement timeout'; END IF; RETURN NEW; END; $$ LANGUAGE plpgsql;
      CREATE TRIGGER refuse BEFORE UPDATE ON bills FOR EACH ROW EXECUTE FUNCTION refuse();`)
    try {
      const { code, text } = await run(true, new Date('2026-12-28T15:05:00.000Z'))
      expect(code).toBe(1)
      expect(text).toContain('STOPPED: canceling statement due to statement timeout.')
      expect(await withGuess()).toBe(GUESSES)
    } finally {
      await db.exec('DROP FUNCTION refuse CASCADE')
    }
  })

  it('the way back puts every text where it was, and leaves one that is there now', async () => {
    const was = await table()
    await run(true)
    expect((await restore(false)).text).toContain('2443 summaries in the file. 2443 of these bills have none in the table now.\nThis was a look.')
    expect(await withGuess()).toBe(0)

    // One bill has a newer text already, another one gets it while this runs.
    const newer = ['119-hr-1', '119-hr-999']
    const write = (id: string) => db.exec(`UPDATE bills SET summary = 'Something newer.' WHERE id = '${id}' AND summary IS NULL`)
    await write(newer[0])
    before = async (method) => { if (method === 'PATCH') await write(newer[1]) }
    const back = await restore(true)
    expect(back).toMatchObject({ code: 0, text: expect.stringContaining('Put back 2441 summaries.') })
    expect(new Set(writes().map((w) => Object.keys(w.rows[0]).join()))).toEqual(new Set(['summary']))
    expect((await table()).map((b) => ({ ...b, updated_at: null }))).toEqual(was.map((b) => ({ ...b, summary: newer.includes(b.id) ? 'Something newer.' : b.summary, updated_at: null })))

    expect(await restore(true)).toMatchObject({ code: 0, text: expect.stringContaining('Nothing to do.') })
    expect(writes()).toEqual([])
  })

  it('takes nothing back from a file it did not save', async () => {
    const file = join(folder, 'other.json')
    for (const content of ['{}', '{"bills":[{"id":"119-hr-1"}]}']) {
      writeFileSync(file, content)
      await expect(restore(true, file)).rejects.toThrow('is not a copy this script saved')
    }
    expect(sent).toEqual([])
  })
})

describe('the command line', () => {
  it('writes only when told to', () => {
    expect(parseArgs([])).toEqual({ write: false, file: null })
    expect(parseArgs(['--write'])).toEqual({ write: true, file: null })
    expect(parseArgs(['--restore', 'a.json'])).toEqual({ write: false, file: 'a.json' })
    expect(parseArgs(['--write', '--restore', 'a.json'])).toEqual({ write: true, file: 'a.json' })
  })
  it.each([[['--wirte']], [['write']], [['--restore']], [['--restore', '--write']], [['--restore', 'a.json', 'b.json']], [['a.json', '--restore']]])('does not guess: %j', (argv) => {
    expect(() => parseArgs(argv)).toThrow('Nothing was written.')
  })
})
