// A real Postgres in the test process (PGlite) for etl/memberTerms.ts, with the
// tables, functions and triggers of our own SQL files, behind the real
// supabase-js client. `answer` is PostgREST in miniature: one request, one
// statement.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

type Row = Record<string, any>
export interface TestDatabase {
  db: SupabaseClient
  pg: PGlite
  /** Every request, in order: "GET member_congress_terms", "POST write_member_terms". */
  sent: string[]
  rows: (table: string) => Promise<Row[]>
}

const TERMS = 'member_congress_terms'
const KEYS: Record<string, string[]> = { [TERMS]: ['bioguide_id', 'congress', 'term_start'], politicians: ['id'], etl_metadata: ['key'] }
const POSTGREST_MAX_ROWS = 1000

const sqlFile = (name: string) => readFileSync(new URL(`../../supabase/${name}`, import.meta.url), 'utf8')
const statement = (sql: string, start: string, end: string) => {
  const from = sql.indexOf(start)
  if (from < 0) throw new Error(`not in our SQL any more: ${start}`)
  return sql.slice(from, sql.indexOf(end, from) + end.length)
}

/** Starting it takes a second or more, so a test file does it once. */
export async function startPostgres(): Promise<PGlite> {
  const pg = new PGlite()
  const schema = sqlFile('schema.sql')
  // The trigger exactly as the migration has it, without the migration's
  // one-time copy of politicians into the table.
  const trigger = sqlFile('migrations/009_politicians_terms_sync_trigger.sql')
  await pg.exec([
    'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;',
    statement(schema, 'CREATE TABLE IF NOT EXISTS politicians (', ');'),
    statement(schema, 'CREATE OR REPLACE FUNCTION update_updated_at_column()', 'plpgsql;'),
    statement(schema, 'CREATE TRIGGER update_politicians_updated_at', ';'),
    statement(schema, 'CREATE TABLE IF NOT EXISTS etl_metadata (', ');'),
    statement(sqlFile('migrations/008_historical_chamber_schema.sql'), `CREATE TABLE IF NOT EXISTS ${TERMS} (`, '\n);'),
    trigger.slice(0, trigger.indexOf('-- Backfill: one-time sync')),
    sqlFile('migrations/20261227100000_write_member_terms.sql'),
    'GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role; GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;',
  ].join('\n'))
  return pg
}

/** The tables emptied and filled again, as they were some months ago. */
export async function seeded(pg: PGlite, seed: { terms: Row[]; politicians: Row[] }): Promise<TestDatabase> {
  const load = async (table: string, rows: Row[]) => {
    if (!rows.length) return
    const columns = Object.keys(rows[0]).map((c) => `"${c}"`).join(', ')
    await pg.query(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM json_populate_recordset(NULL::${table}, $1::json)`, [JSON.stringify(rows)])
  }
  await pg.exec(`TRUNCATE politicians, ${TERMS}, etl_metadata; ALTER TABLE ${TERMS} DISABLE TRIGGER USER;`)
  await load('politicians', seed.politicians)
  await load(TERMS, seed.terms)
  await pg.exec(`UPDATE ${TERMS} SET created_at = '2026-05-21', updated_at = '2026-05-21'; ALTER TABLE ${TERMS} ENABLE TRIGGER USER;`)

  const sent: string[] = []
  const answer = async (url: URL, init: RequestInit): Promise<unknown> => {
    const name = url.pathname.split('/').at(-1)!
    if (url.pathname.includes('/rpc/')) {
      const args = JSON.parse(String(init.body))
      const names = Object.keys(args)
      const { rows: [{ result }] } = await pg.query<{ result: unknown }>(
        `SELECT ${name}(${names.map((n, i) => `${n} => $${i + 1}::jsonb`).join(', ')}) AS result`, names.map((n) => JSON.stringify(args[n])))
      return result
    }
    if (init.method === 'POST') {
      await load(name, JSON.parse(String(init.body)))
      return null
    }
    if ((init.method ?? 'GET') !== 'GET') throw new Error(`${init.method} is not in this stand-in`)
    const args: unknown[] = []
    const tests: string[] = []
    for (const [column, rule] of url.searchParams) {
      if (['select', 'order', 'limit', 'offset'].includes(column)) continue
      const [, op, value] = /^(gte|eq)\.(\d+)$/.exec(rule) ?? []
      if (!op) throw new Error(`${rule} is not in this stand-in`)
      tests.push(`t."${column}" ${op === 'eq' ? '=' : '>='} $${args.push(Number(value))}`)
    }
    const order = (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map((o) => `t."${o.replace(/\.asc$/, '')}"`)
    const limit = Math.min(Number(url.searchParams.get('limit') ?? POSTGREST_MAX_ROWS), POSTGREST_MAX_ROWS)
    const { rows: [{ body }] } = await pg.query<{ body: string }>(`SELECT coalesce(json_agg(a), '[]')::text AS body FROM (SELECT t.* FROM "${name}" t
      ${tests.length ? `WHERE ${tests.join(' AND ')}` : ''} ${order.length ? `ORDER BY ${order.join(', ')}` : ''} LIMIT ${limit} OFFSET ${Number(url.searchParams.get('offset') ?? 0)}) a`, args)
    return JSON.parse(body)
  }
  const db = createClient('http://database.test', 'key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input))
        sent.push(`${init.method ?? 'GET'} ${url.pathname.split('/').at(-1)}`)
        try {
          return Response.json(await answer(url, init))
        } catch (error: any) {
          return Response.json({ code: error.code ?? '', message: error.message, details: null, hint: null }, { status: 400 })
        }
      },
    },
  })
  return {
    db, pg, sent,
    rows: async (table) => JSON.parse((await pg.query<{ body: string }>(`SELECT coalesce(json_agg(t ORDER BY ${KEYS[table].map((k) => `t."${k}"::text COLLATE "C"`).join(', ')}), '[]')::text AS body FROM "${table}" t`)).rows[0].body),
  }
}
