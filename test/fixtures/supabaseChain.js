// Stand-in for a supabase-js client. `from(table)` returns a chainable,
// thenable query builder: every builder method records its call and returns
// the builder; awaiting the builder resolves to the canned response for that
// table. A table's response is one { data, error, count } object, an array
// of them consumed in order (the last one repeats), or a function of the
// recorded call ({ table, ops }) for tables read more than one way.
// `rpc(fn, args)` works the same way, keyed as `rpc:<fn>` (its args are
// recorded as the first op, ['rpc', fn, args]).
export function makeSupabaseMock() {
  const responses = {}
  const calls = []
  const METHODS = [
    'select', 'insert', 'update', 'delete', 'upsert',
    'eq', 'neq', 'in', 'is', 'not', 'gt', 'gte', 'lt', 'lte', 'ilike', 'like', 'or',
    'order', 'limit', 'range', 'maybeSingle', 'single',
  ]

  function respond(table, call) {
    const r = responses[table]
    if (typeof r === 'function') return r(call) || { data: null, error: null }
    if (Array.isArray(r)) return r.length > 1 ? r.shift() : (r[0] || { data: null, error: null })
    return r || { data: null, error: null }
  }

  function from(table) {
    const call = { table, ops: [] }
    calls.push(call)
    const chain = {}
    for (const m of METHODS) {
      chain[m] = (...args) => { call.ops.push([m, ...args]); return chain }
    }
    chain.then = (resolve, reject) => Promise.resolve(respond(table, call)).then(resolve, reject)
    return chain
  }

  function rpc(fn, args) {
    const chain = from(`rpc:${fn}`)
    calls[calls.length - 1].ops.push(['rpc', fn, args])
    return chain
  }

  // Every recorded call of `name` against `table`, e.g. ops('bills', 'in').
  function ops(table, name) {
    return calls.filter((c) => c.table === table).flatMap((c) => c.ops.filter((o) => o[0] === name))
  }

  function tables() { return calls.map((c) => c.table) }

  function reset() {
    for (const k of Object.keys(responses)) delete responses[k]
    calls.length = 0
  }

  return { from, rpc, responses, calls, ops, tables, reset }
}

/**
 * A response for one table that answers every read from the same rows, so one
 * small set of facts serves a page, an endpoint and a count alike:
 * `db.responses.votes = tableOf(rows)`.
 */
export function tableOf(rows) {
  const like = (v, pattern, flags) => new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`, flags).test(v ?? '')
  const tests = {
    eq: (v, x) => v === x, in: (v, list) => list.includes(v), is: (v, x) => (v ?? null) === x,
    gt: (v, x) => v > x, gte: (v, x) => v >= x, lt: (v, x) => v < x, lte: (v, x) => v <= x,
    like: (v, p) => like(v, p, ''), ilike: (v, p) => like(v, p, 'i'),
    not: (v, op, x) => (op === 'in' ? !x.slice(1, -1).split(',').includes(v) : (v ?? null) !== x),
  }
  // PostgREST's own text: "and(id.eq.1,day.gt.2025-01-03),id.in.(2,3)"
  const rules = (text) => [...text.matchAll(/(?:[^,()]|\((?:[^()]|\([^()]*\))*\))+/g)].map((m) => m[0])
  const holds = (row, rule) => {
    if (rule.startsWith('and(')) return rules(rule.slice(4, -1)).every((r) => holds(row, r))
    const [, column, not, op, value] = /^(\w+)\.(not\.)?(\w+)\.(.*)$/.exec(rule)
    return tests[op](row[column], op === 'in' ? value.slice(1, -1).split(',') : value) !== Boolean(not)
  }
  tests.or = (_, row, text) => rules(text).some((rule) => holds(row, rule))
  return ({ ops }) => {
    let data = rows.filter((row) => ops.every(([op, column, ...rest]) => (op === 'or' ? tests.or(null, row, column) : !tests[op] || tests[op](row[column], ...rest))))
    const count = data.length
    for (const [, column, { ascending = true } = {}] of ops.filter(([op]) => op === 'order').reverse()) {
      data = [...data].sort((a, b) => (a[column] < b[column] ? -1 : a[column] > b[column] ? 1 : 0) * (ascending ? 1 : -1))
    }
    for (const [op, a, b] of ops) data = op === 'range' ? data.slice(a, b + 1) : op === 'limit' ? data.slice(0, a) : data
    const one = ops.some(([op]) => op === 'maybeSingle' || op === 'single')
    return { data: one ? data[0] ?? null : data, count, error: null }
  }
}
