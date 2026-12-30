// Read a bill's plain-English explanation, writing it first when it is not
// cached yet. The writing happens once per bill (shared/billExplainer.js);
// every later reader gets the stored row.
//
// Callers: api/explain.js (website, iOS app) and the explain_bill MCP tool.
// The API's bill lists read stored rows only (withSummaries).

import { supabaseAdmin } from './supabase.js'
import { billSummary, explanationSentence } from './billSummary.js'
import { explainBill, parseBillKey, EXPLAINER_MODEL, EXPLAINER_PROMPT_VERSION } from '../../shared/billExplainer.js'
import { isPublicRecordPreview } from '../../shared/publicRecordPreview.js'

const COLUMNS = 'bill_key, bill_title, explanation, paragraphs, key_points, source_kind, source_label, source_date, source_url, created_at'

// Two readers of the same uncached bill on one instance share one model call.
const inFlight = new Map()

// Site-wide ceiling on explanations written because a reader opened a bill
// (the ETL's pre-warm is not counted). Per-IP limits only hold per instance
// without Upstash, so this is the real bound on model spend.
const DAILY_ON_DEMAND_CAP = Number(process.env.EXPLAIN_DAILY_CAP) || 500

async function onDemandWrittenToday() {
  const since = new Date()
  since.setUTCHours(0, 0, 0, 0)
  const { count, error } = await supabaseAdmin
    .from('bill_explanations')
    .select('bill_key', { count: 'exact', head: true })
    .eq('generated_by', 'on_demand')
    .gte('created_at', since.toISOString())
  if (error) throw new Error(`explanation count failed: ${error.message}`)
  return count || 0
}

export function explanationPayload(row) {
  if (!row) return null
  return {
    summary: row.explanation,
    paragraphs: (row.paragraphs || []).slice(1),
    key_points: row.key_points || [],
    source: {
      kind: row.source_kind,
      label: row.source_label,
      date: row.source_date,
      url: row.source_url,
    },
    written_by: `AI, from the official ${row.source_kind === 'crs-summary' ? 'summary' : 'text'}`,
    model: EXPLAINER_MODEL,
    generated_at: row.created_at || null,
  }
}

// Throws on a database error: a failed read must not look like a cache miss,
// or every request would pay for a new explanation.
// Congress can replace a bill's whole text and title. An explanation written
// for the old title counts as missing, so a new one is written in its place.
// So does one that names no source, and one of a bill we do not carry.
export async function readExplanation(billKey) {
  const { data, error } = await supabaseAdmin
    .from('bill_explanations')
    .select(COLUMNS)
    .eq('bill_key', billKey)
    .eq('model', EXPLAINER_MODEL)
    .eq('prompt_version', EXPLAINER_PROMPT_VERSION)
    .maybeSingle()
  if (error) throw new Error(`explanation read failed: ${error.message}`)
  if (!data) return null
  const { data: bill, error: billError } = await supabaseAdmin.from('bills').select('title').eq('id', billKey).maybeSingle()
  if (billError) throw new Error(`bill title read failed: ${billError.message}`)
  if (!explanationSentence(bill, data)) return null
  return data
}

// bill id -> its stored explanation, only what a summary needs, in one read.
async function readSentences(ids) {
  const unique = [...new Set(ids)]
  if (!unique.length) return new Map()
  const { data, error } = await supabaseAdmin
    .from('bill_explanations')
    .select('bill_key, bill_title, explanation, source_kind')
    .in('bill_key', unique)
    .eq('model', EXPLAINER_MODEL)
    .eq('prompt_version', EXPLAINER_PROMPT_VERSION)
  if (error) throw new Error(`explanations read failed: ${error.message}`)
  return new Map((data || []).map((row) => [row.bill_key, row]))
}

// The same bills, each with its `summary` and `summary_source` (billSummary.js).
// They need `id`, `title` and `crs_summary`. A list keeps its order and its
// nulls, and may name a bill many times: a page of any length is one read.
// Throws on a database error: null says that a bill has no summary.
export async function withSummaries(bills) {
  const rows = await readSentences(bills.filter((b) => b && !b.crs_summary).map((b) => b.id))
  return bills.map((b) => b && { ...b, ...billSummary(b, rows.get(b.id)) })
}

// bill id -> { summary, summary_source }, for rows that only know the id.
export async function summariesById(ids) {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return new Map()
  const [bills, rows] = await Promise.all([
    supabaseAdmin.from('bills').select('id, title, crs_summary').in('id', unique),
    readSentences(unique),
  ])
  if (bills.error) throw new Error(`bills read failed: ${bills.error.message}`)
  return new Map((bills.data || []).map((b) => [b.id, billSummary(b, rows.get(b.id))]))
}

/**
 * @returns {Promise<{status: 'ok', row} | {status: 'not_found'|'no_source'|'rejected'|'unavailable', reason?: string}>}
 *   `allowGenerate: false` only reads the cache.
 */
export async function getOrCreateExplanation(billKey, { allowGenerate = true } = {}) {
  const key = parseBillKey(billKey)
  if (!key) return { status: 'not_found' }
  const id = `${key.congress}-${key.type}-${key.number}`

  const cached = await readExplanation(id)
  if (cached) return { status: 'ok', row: cached }
  // The QA preview can read but not store, so it would pay for the same bill at every visit.
  if (!allowGenerate || isPublicRecordPreview(process.env)) return { status: 'unavailable', reason: 'not_cached' }

  if (inFlight.has(id)) return inFlight.get(id)
  const job = (async () => {
    // Only bills we carry. This also keeps arbitrary ids from spending model calls.
    const { data: bill, error: billError } = await supabaseAdmin.from('bills').select('id, title, crs_summary').eq('id', id).maybeSingle()
    if (billError) {
      console.error(`[explain] ${id} bill read failed:`, billError.message)
      return { status: 'unavailable', reason: 'database_error' }
    }
    if (!bill) return { status: 'not_found' }
    if (await onDemandWrittenToday() >= DAILY_ON_DEMAND_CAP) {
      console.warn(`[explain] daily cap of ${DAILY_ON_DEMAND_CAP} reached; ${id} not written`)
      return { status: 'unavailable', reason: 'daily_cap' }
    }

    let out
    try {
      out = await explainBill(
        { key, title: bill.title, crsSummary: bill.crs_summary },
        { congressApiKey: process.env.CONGRESS_API_KEY, openaiApiKey: process.env.OPENAI_API_KEY },
      )
    } catch (err) {
      console.error(`[explain] ${id} failed:`, err?.message)
      return { status: 'unavailable', reason: 'source_or_model_error' }
    }
    if (out.status !== 'ok') return { status: out.status, reason: out.reason }

    // The date is written out because a replaced row would keep its old one, and then
    // not count towards today's cap.
    const written = { ...out.row, created_at: new Date().toISOString() }
    const { error } = await supabaseAdmin.from('bill_explanations').upsert({ ...written, generated_by: 'on_demand' })
    if (error) console.error(`[explain] ${id} cache write failed:`, error.message)
    return { status: 'ok', row: written }
  })()
  inFlight.set(id, job)
  try {
    return await job
  } finally {
    inFlight.delete(id)
  }
}
