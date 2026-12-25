// Two databases for the tests of etl/memberTerms.ts, both behind the real
// supabase-js client:
//
//   plain rows     arrays that do what migration 009's trigger does. Always there.
//   real Postgres  PGlite, with the tables, functions and triggers of our own
//                  SQL files. Runs when the package is installed, or when PGLITE
//                  names its dist/index.js. Skipped otherwise.
//
// `answer` is PostgREST in miniature: one request, one statement.
import { readFileSync } from 'node:fs'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

type Row = Record<string, any>
export interface Sent { method: string; table: string; rows: Row[]; where: [string, string, string][] }
interface Read extends Sent { select: string[] | null; order: string[]; from: number; limit: number; count: boolean }
type Answer = { rows: Row[]; count: number }

export interface TestDatabase {
  db: SupabaseClient
  /** Every request, in order. */
  sent: Sent[]
  /** Set to make a request fail, or to stop the process in the middle of one. */
  before: (request: Sent) => void
  rows: (table: string) => Promise<Row[]>
}

const TERMS = 'member_congress_terms'
const KEYS: Record<string, string[]> = { [TERMS]: ['bioguide_id', 'congress', 'term_start'], politicians: ['id'] }
// UPDATE OF ..., in migration 009.
const TRIGGER_COLUMNS = ['party', 'state', 'district', 'chamber', 'congress', 'term_start']
const POSTGREST_MAX_ROWS = 1000

function read(input: RequestInfo | URL, init: RequestInit = {}): Read {
  const url = new URL(String(input))
  const where: Read['where'] = []
  for (const [column, rule] of url.searchParams) {
    if (['select', 'order', 'limit', 'offset', 'columns'].includes(column)) continue
    const [, op, value] = /^(\w+)\.(.*)$/s.exec(rule)!
    if (!['eq', 'gte', 'in'].includes(op)) throw new Error(`operator ${op} is not in this stand-in`)
    where.push([column, op, value])
  }
  const body = init.body ? JSON.parse(String(init.body)) : []
  return {
    method: init.method ?? 'GET',
    table: url.pathname.split('/').at(-1)!,
    rows: Array.isArray(body) ? body : [body],
    where,
    select: ['*', null].includes(url.searchParams.get('select')) ? null : url.searchParams.get('select')!.split(',').map((c) => c.trim()),
    order: (url.searchParams.get('order') ?? '').split(',').filter(Boolean).map((o) => o.replace(/\.asc$/, '')),
    from: Number(url.searchParams.get('offset') ?? 0),
    limit: Math.min(Number(url.searchParams.get('limit') ?? POSTGREST_MAX_ROWS), POSTGREST_MAX_ROWS),
    count: /count=exact/.test(new Headers(init.headers).get('prefer') ?? ''),
  }
}
const listOf = (value: string) => value.slice(1, -1).split(',').map((v) => v.replace(/^"|"$/g, ''))

function connect(answer: (request: Read) => Promise<Answer>) {
  const sent: Sent[] = []
  const hooks = { before: (_: Sent) => {} }
  const db = createClient('http://database.test', 'key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        const request = read(input, init)
        hooks.before(request)
        sent.push({ method: request.method, table: request.table, rows: request.rows, where: request.where })
        try {
          const { rows, count } = await answer(request)
          const headers = { 'content-type': 'application/json', ...(request.count && { 'content-range': `*/${count}` }) }
          return request.method === 'GET' ? Response.json(rows, { headers }) : new Response(null, { status: request.method === 'POST' ? 201 : 204, headers })
        } catch (error: any) {
          return Response.json({ code: error.code ?? '', message: error.message, details: null, hint: null }, { status: 400 })
        }
      },
    },
  })
  return { db, sent, hooks }
}

const compare = (a: unknown, b: unknown) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)

export async function plainRows(seed: { terms: Row[]; politicians: Row[] }): Promise<TestDatabase> {
  const tables: Record<string, Row[]> = {
    [TERMS]: seed.terms.map((r) => ({ caucus: null, reason_for_end: null, ...r })),
    politicians: seed.politicians.map((r) => ({ ...r })),
  }
  const syncPolitician = (id: string) => {
    const newest = tables[TERMS].filter((t) => t.bioguide_id === id)
      .sort((a, b) => b.congress - a.congress || compare(b.term_start, a.term_start))[0]
    const politician = tables.politicians.find((p) => p.id === id)
    if (newest && politician) Object.assign(politician, { party: newest.party, state: newest.state, district: newest.district, chamber: newest.chamber })
  }
  const keyOf = (table: string, row: Row) => KEYS[table].map((k) => row[k]).join(' ')
  const { db, sent, hooks } = connect(async ({ method, table, rows, where, select, order, from, limit }) => {
    const all = tables[table]
    const matches = all.filter((row) => where.every(([column, op, value]) =>
      op === 'in' ? listOf(value).includes(String(row[column])) : op === 'gte' ? Number(row[column]) >= Number(value) : String(row[column]) === value))
    if (method === 'GET') {
      const sorted = [...matches].sort((a, b) => order.map((o) => compare(a[o], b[o])).find(Boolean) ?? 0)
      return { rows: sorted.slice(from, from + limit).map((r) => Object.fromEntries((select ?? Object.keys(r)).map((c) => [c, r[c]]))), count: matches.length }
    }
    const taken = new Set(all.map((r) => keyOf(table, r)))
    if (method === 'POST') {
      for (const row of rows) {
        if (taken.has(keyOf(table, row))) throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' })
      }
      for (const row of rows) all.push({ caucus: null, reason_for_end: null, ...row })
      if (table === TERMS) for (const row of rows) syncPolitician(row.bioguide_id)
      return { rows: [], count: rows.length }
    }
    const set = rows[0]
    for (const row of matches) {
      const next = keyOf(table, { ...row, ...set })
      if (next !== keyOf(table, row) && taken.has(next)) throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' })
      Object.assign(row, set)
    }
    if (table === TERMS && Object.keys(set).some((c) => TRIGGER_COLUMNS.includes(c))) for (const row of matches) syncPolitician(row.bioguide_id)
    return { rows: [], count: matches.length }
  })
  return {
    db, sent,
    get before() { return hooks.before },
    set before(f) { hooks.before = f },
    rows: async (table) => tables[table].map((r) => ({ ...r })).sort((a, b) => compare(keyOf(table, a), keyOf(table, b))),
  }
}

/** The PGlite class, or null when it is not installed. */
export async function findPGlite(): Promise<any> {
  const name = process.env.PGLITE || ['@electric-sql', 'pglite'].join('/')
  try {
    return (await import(/* @vite-ignore */ name)).PGlite
  } catch {
    return null
  }
}

const sqlFile = (name: string) => readFileSync(new URL(`../../supabase/${name}`, import.meta.url), 'utf8')
const statement = (sql: string, start: string, end: string) => {
  const from = sql.indexOf(start)
  if (from < 0) throw new Error(`not in our SQL any more: ${start}`)
  return sql.slice(from, sql.indexOf(end, from) + end.length)
}

/** Starting it takes a second or more, so a test file does it once. */
export async function startPostgres(PGlite: any): Promise<any> {
  const pg = new PGlite()
  const schema = sqlFile('schema.sql')
  // The trigger exactly as the migration has it, without the migration's
  // one-time copy of politicians into the table.
  const trigger = sqlFile('migrations/009_politicians_terms_sync_trigger.sql')
  await pg.exec([
    statement(schema, 'CREATE TABLE IF NOT EXISTS politicians (', ');'),
    statement(schema, 'CREATE OR REPLACE FUNCTION update_updated_at_column()', 'plpgsql;'),
    statement(schema, 'CREATE TRIGGER update_politicians_updated_at', ';'),
    statement(sqlFile('migrations/008_historical_chamber_schema.sql'), `CREATE TABLE IF NOT EXISTS ${TERMS} (`, '\n);'),
    trigger.slice(0, trigger.indexOf('-- Backfill: one-time sync')),
  ].join('\n'))
  return pg
}

/** The tables emptied and filled again, on a Postgres from startPostgres. */
export async function realPostgres(pg: any, seed: { terms: Row[]; politicians: Row[] }): Promise<TestDatabase> {
  const load = (table: string, rows: Row[]) => {
    if (!rows.length) return null
    const columns = Object.keys(rows[0]).map((c) => `"${c}"`).join(', ')
    return pg.query(`INSERT INTO ${table} (${columns}) SELECT ${columns} FROM json_populate_recordset(NULL::${table}, $1::json)`, [JSON.stringify(rows)])
  }
  await pg.exec(`TRUNCATE politicians, ${TERMS}; ALTER TABLE ${TERMS} DISABLE TRIGGER USER;`)
  await load('politicians', seed.politicians)
  await load(TERMS, seed.terms)
  await pg.exec(`ALTER TABLE ${TERMS} ENABLE TRIGGER USER;`)

  const { db, sent, hooks } = connect(async ({ method, table, rows, where, select, order, from, limit }) => {
    const args: unknown[] = []
    const bind = (value: unknown) => `$${args.push(value)}`
    const body = method === 'GET' ? '' : bind(JSON.stringify(method === 'POST' ? rows : rows[0]))
    const tests = where.map(([column, op, value]) =>
      op === 'in' ? `t."${column}"::text = ANY (${bind(listOf(value))}::text[])`
        : op === 'gte' ? `t."${column}"::numeric >= ${bind(value)}::numeric` : `t."${column}"::text = ${bind(value)}`)
    const filter = tests.length ? `WHERE ${tests.join(' AND ')}` : ''
    if (method === 'GET') {
      const sort = order.length ? `ORDER BY ${order.map((c) => `t."${c}"`).join(', ')}` : ''
      const { rows: [{ body: text }] } = await pg.query(`SELECT coalesce(json_agg(a), '[]')::text AS body FROM (SELECT ${select ? select.map((c) => `t."${c}"`).join(', ') : 't.*'} FROM "${table}" t ${filter} ${sort} LIMIT ${limit} OFFSET ${from}) a`, args)
      const found = JSON.parse(text)
      return { rows: found, count: found.length }
    }
    if (method === 'POST') {
      const columns = [...new Set(rows.flatMap(Object.keys))].map((c) => `"${c}"`).join(', ')
      const { affectedRows } = await pg.query(`INSERT INTO "${table}" (${columns}) SELECT ${columns} FROM json_populate_recordset(NULL::"${table}", ${body}::json)`, args)
      return { rows: [], count: affectedRows }
    }
    const set = Object.keys(rows[0]).map((c) => `"${c}" = new."${c}"`).join(', ')
    const { affectedRows } = await pg.query(`UPDATE "${table}" t SET ${set} FROM json_populate_record(NULL::"${table}", ${body}::json) AS new ${filter}`, args)
    return { rows: [], count: affectedRows }
  })
  return {
    db, sent,
    get before() { return hooks.before },
    set before(f) { hooks.before = f },
    rows: async (table) => JSON.parse((await pg.query(`SELECT coalesce(json_agg(t ORDER BY ${KEYS[table].map((k) => `t."${k}"::text COLLATE "C"`).join(', ')}), '[]')::text AS body FROM "${table}" t`)).rows[0].body),
  }
}
