// A real Postgres in the test process (PGlite), with the tables an election of
// the Speaker touches as production has them before migration 20261226110000
// (roll_calls.official_result, from 20261226100000, goes live first):
// row-level security, policies, grants, two security_invoker views, and more
// than one check on votes. And PostgREST in miniature, so that the real
// supabase-js client runs on it: one request, one SQL statement.
import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'

export const MIGRATION = readFileSync(new URL('../../supabase/migrations/20261226110000_named_ballots.sql', import.meta.url), 'utf8')

const ROLES = 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE ROLE view_owner;'

const TABLES = `
  DROP SCHEMA IF EXISTS public CASCADE;
  CREATE SCHEMA public;
  GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role, view_owner;
  CREATE TABLE politicians (id TEXT PRIMARY KEY, name TEXT NOT NULL, chamber TEXT NOT NULL, state TEXT NOT NULL, district TEXT, party TEXT NOT NULL, photo_url TEXT);
  CREATE TABLE bills (id TEXT PRIMARY KEY, title TEXT);
  CREATE TABLE roll_calls (id TEXT PRIMARY KEY, bill_id TEXT, question TEXT, description TEXT, voted_at DATE, updated_at TIMESTAMPTZ, official_result TEXT);
  CREATE TABLE member_stats (
    politician_id TEXT NOT NULL REFERENCES politicians(id), congress INTEGER NOT NULL, total_votes INTEGER DEFAULT 0, yea_count INTEGER DEFAULT 0, nay_count INTEGER DEFAULT 0,
    present_count INTEGER DEFAULT 0, not_voting_count INTEGER DEFAULT 0, party_loyalty_pct INTEGER DEFAULT 0, updated_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY (politician_id, congress));
  CREATE TABLE votes (
    id BIGSERIAL PRIMARY KEY,
    politician_id TEXT NOT NULL REFERENCES politicians(id) ON DELETE CASCADE,
    bill_id TEXT REFERENCES bills(id) ON DELETE SET NULL,
    position TEXT NOT NULL CONSTRAINT vote_words CHECK (position IN ('Yea', 'Nay', 'Present', 'Not Voting')),
    voted_at DATE NOT NULL,
    source_url TEXT NOT NULL,
    roll_call_id TEXT,
    CONSTRAINT votes_source_check CHECK (length(source_url) > 0),
    CONSTRAINT votes_words_check CHECK (position = btrim(position)),
    CONSTRAINT votes_roll_call_politician_unique UNIQUE (roll_call_id, politician_id));
  CREATE INDEX idx_votes_politician ON votes (politician_id);
  ALTER TABLE votes ENABLE ROW LEVEL SECURITY;
  ALTER TABLE votes FORCE ROW LEVEL SECURITY;
  CREATE POLICY "Votes are viewable by everyone" ON votes FOR SELECT USING (true);
  CREATE POLICY "Service writes votes" ON votes FOR ALL TO service_role USING (true) WITH CHECK (true);
  CREATE VIEW recent_votes_with_details AS
    SELECT v.id, v.position, v.voted_at, p.id AS politician_id, p.name AS politician_name, b.title AS bill_title, v.roll_call_id
    FROM votes v JOIN politicians p ON v.politician_id = p.id LEFT JOIN bills b ON v.bill_id = b.id ORDER BY v.voted_at DESC;
  CREATE VIEW politician_vote_summary WITH (security_barrier = true) AS
    SELECT p.id, COUNT(*) FILTER (WHERE v.position = 'Not Voting') AS not_voting_count, COUNT(v.id) AS total_votes FROM politicians p LEFT JOIN votes v ON p.id = v.politician_id GROUP BY p.id;
  ALTER VIEW recent_votes_with_details SET (security_invoker = true);
  ALTER VIEW politician_vote_summary SET (security_invoker = true);
  ALTER VIEW politician_vote_summary OWNER TO view_owner;
  GRANT SELECT ON politicians, votes, recent_votes_with_details TO anon, authenticated;
  GRANT SELECT ON politician_vote_summary TO authenticated;
  GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
`

/** Time for beforeAll: Postgres starts in about a second, much later on a busy machine. */
export const DATABASE_START = 60_000

export async function openDatabase(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(ROLES)
  return db
}

/** Empty tables again, as before the migration. */
export const resetTables = (db: PGlite) => db.exec(TABLES)

export const query = async <T = any>(db: PGlite, sql: string): Promise<T[]> => (await db.query<T>(sql)).rows

export interface Sent { method: string; table: string; rows: any[] }

/** Supabase answers with no more rows than this, whatever is asked. It counts them all, if asked. */
const MOST_ROWS = 1000

/** `fetch` for supabase-js. Every request is noted in `sent`. */
export function postgrest(db: PGlite, sent: Sent[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input))
    const table = url.pathname.split('/').at(-1)!
    const method = init.method ?? 'GET'
    const args: unknown[] = []
    const test = (column: string, rule: string) => {
      const [, op, value] = /^(\w+)\.(.*)$/s.exec(rule)!
      if (op === 'is' || rule.startsWith('not.is.')) return `"${column}" ${rule.replace(/^not\.is\./, 'IS NOT ').replace(/^is\./, 'IS ')}`
      const compare = ({ gt: '>', lte: '<=' } as Record<string, string>)[op]
      if (compare) return `"${column}" ${compare} $${args.push(value)}`
      args.push(op === 'in' ? value.slice(1, -1).split(',') : value)
      const range = ({ gt: '>', gte: '>=', lt: '<' } as Record<string, string>)[op]
      if (range) return `"${column}" ${range} $${args.length}`
      const sign = ({ eq: '= $', in: '= ANY ($', like: 'LIKE $', ilike: 'ILIKE $' } as Record<string, string>)[op]
      if (!sign) throw new Error(`operator ${op} is not in this stand-in`)
      return `"${column}"::text ${sign}${args.length}${op === 'in' ? ')' : ''}`
    }
    const list = (names: string | null) => names === '*' ? '*' : (names ?? '').split(',').map((n) => `"${n.replace(/"/g, '')}"`).join(', ')
    let sql: string
    let count = 'count(*)'
    if (method === 'POST') {
      const rows = [JSON.parse(String(init.body))].flat()
      sent.push({ method, table, rows })
      args.push(JSON.stringify(rows))
      const columns = Object.keys(Object.assign({}, ...rows)).map((c) => `"${c}"`)
      const merge = /merge-duplicates/.test(new Headers(init.headers).get('prefer') ?? '')
      const conflict = !url.searchParams.has('on_conflict') ? ''
        : `ON CONFLICT (${list(url.searchParams.get('on_conflict'))}) DO ${merge ? `UPDATE SET ${columns.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}` : 'NOTHING'}`
      sql = `INSERT INTO "${table}" (${columns}) SELECT ${columns} FROM json_populate_recordset(NULL::"${table}", $1::json) ${conflict} RETURNING *`
    } else {
      const change = method === 'PATCH' ? JSON.parse(String(init.body)) as Record<string, unknown> : null
      sent.push({ method, table, rows: change ? [change] : [] })
      const set = Object.entries(change ?? {}).map(([column, value]) => `"${column}" = $${args.push(value)}`)
      const where: string[] = []
      for (const [key, value] of url.searchParams) {
        if (['select', 'order', 'limit', 'offset'].includes(key)) continue
        where.push(key === 'or' ? `(${value.slice(1, -1).split(/,(?![^(]*\))/).map((rule) => test(rule.split('.')[0], rule.slice(rule.indexOf('.') + 1))).join(' OR ')})` : test(key, value))
      }
      const order = (url.searchParams.get('order') ?? '').replace(/\.nullslast/g, ' NULLS LAST').replace(/\./g, ' ')
      const limit = Math.min(Number(url.searchParams.get('limit') ?? MOST_ROWS), MOST_ROWS)
      const which = where.length ? `WHERE ${where.join(' AND ')}` : ''
      if (!change && method !== 'DELETE') count = `(SELECT count(*) FROM "${table}" ${which})`
      sql = change ? `UPDATE "${table}" SET ${set} ${which} RETURNING *`
        : method === 'DELETE' ? `DELETE FROM "${table}" ${which} RETURNING *`
        : `SELECT ${list(url.searchParams.get('select'))} FROM "${table}" ${which} ${order && `ORDER BY ${order}`} LIMIT ${limit} OFFSET ${Number(url.searchParams.get('offset') ?? 0)}`
    }
    try {
      const { rows: [{ body, n }] } = await db.query<{ body: string; n: number }>(`WITH answer AS (${sql}) SELECT coalesce(json_agg(answer), '[]')::text AS body, ${count}::int AS n FROM answer`, args)
      return new Response(body, { status: method === 'POST' ? 201 : 200, headers: { 'content-type': 'application/json', 'content-range': `*/${n}` } })
    } catch (error: any) {
      return Response.json({ code: error.code, message: error.message, details: null, hint: null }, { status: 400 })
    }
  }) as typeof fetch
}
