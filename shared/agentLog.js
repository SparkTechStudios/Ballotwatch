// Write one agent_events row. Fire-and-forget: callers pass the returned
// promise to waitUntil (middleware) or ignore it (api/mcp.js); it never
// throws. Uses fetch and Web Crypto only, so it runs in Routing Middleware
// and in Node functions alike.
//
// The IP is stored only as a keyed hash, with the same key and rule as
// api/_lib/clientIp.js: no RATE_LIMIT_SALT in production means no hash.

async function hashIp(ip) {
  const env = globalThis.process?.env || {}
  const secret = env.RATE_LIMIT_SALT
  if (!ip || (!secret && env.VERCEL_ENV === 'production')) return null
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret || 'ballotwatch-dev'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(String(ip)))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32)
}

export function clientIpFromHeaders(get) {
  const v = get('x-vercel-forwarded-for') || get('x-real-ip') || get('x-forwarded-for') || ''
  return v.split(',')[0].trim() || null
}

const BILL = '(h\\.?\\s?r|s|[hs]\\.?\\s?(j\\.?|con\\.?)?\\s?res)'
const KEPT = [
  /^\d+(st|nd|rd|th)\W*$/i, // the 118th
  new RegExp(`^\\W*(\\d+-)?${BILL}[.-]?\\d+\\W*$`, 'i'), // hr1520, 119-hr-1
]
// HR 1520, Public Law 119-163, roll call 12, District 4
const NAMED_BEFORE = new RegExp(`(^|[\\s(])(${BILL}|public law|p\\.?l|roll( call)?|vote|title|section|district|congress)\\.?\\s+(no\\.?\\s+)?$`, 'i')
// 119 hr 1, 119 Congress votes
const CONGRESS = /^(9[3-9]|1[0-2]\d)$/
const NAMED_AFTER = new RegExp(`^\\s+(${BILL}\\.?\\s*\\d+\\b|congress(\\W*$|\\s+(bills?|laws?|votes?|members?|session)\\b))`, 'i')
const YEAR = /^(19|20)\d\d\W*$/
// Unless it may be an address after all: 2025 Main St, 2025 S 400 E, 119 Congress Ave, 2025 Broadway, New York.
const STREET_AFTER = new RegExp(`^[^,]*,|^(\\s+[\\w.'’-]+){0,3}?\\s+([nsew]|[ns][ew]|(north|south)(east|west)?|east|west)\\b(?!\\W*\\d+\\W*$)|^(\\s+[\\w.'’-]+){1,5}?\\s+(street|st|avenue|ave|av|road|rd|drive|dr|lane|ln|boulevard|blvd|court|ct|way|place|pl|terrace|ter|circle|cir|loop|trail|trl|square|sq|plaza|alley|row|run|highway|hwy|route|rte|parkway|pkwy|pike|turnpike|apt|unit|suite|ste)\\b`, 'i')

/**
 * What somebody typed, without house numbers: a street address is somebody's home. Any number in a phrase could be one,
 * so it stays only where it names a bill, a law, a vote, a Congress or a year. The words around it stay.
 */
export function hideHouseNumbers(text) {
  if (!/\s/.test(text)) return text
  text = text.slice(0, 500) // the log keeps less than that
  return text.replace(/[^\s,;]*\d[^\s,;]*/g, (word, at) => {
    const after = text.slice(at + word.length)
    const kept = KEPT.some((pattern) => pattern.test(word))
      || NAMED_BEFORE.test(text.slice(0, at)) || (CONGRESS.test(word) && NAMED_AFTER.test(after) && !STREET_AFTER.test(after))
      || (YEAR.test(word) && !STREET_AFTER.test(after))
    return kept ? word : '#'
  })
}

/** The path and query of a request, for the log. */
export function pathForLog(url) {
  const path = url.pathname.split('/').map((part) => {
    try {
      const typed = decodeURIComponent(part).replaceAll('+', ' ')
      const hidden = hideHouseNumbers(typed)
      return hidden === typed ? part : encodeURIComponent(hidden)
    } catch {
      return '(unreadable)' // not valid percent-encoding
    }
  }).join('/')
  const typed = [...url.searchParams]
  const hidden = typed.map((pair) => pair.map(hideHouseNumbers))
  const search = String(hidden) === String(typed) ? url.search : `?${new URLSearchParams(hidden)}`
  return path + (search.length > 1 ? search.slice(0, 200) : '')
}

/**
 * @param {object} e
 * @param {string} e.surface  page | api | mcp | file
 * @param {string} e.path
 * @param {{agent:string, operator:string|null, purpose:string}} e.who
 * @param {string} [e.event]  request | mcp_initialize | mcp_tool
 * @param {string} [e.tool]
 * @param {object} [e.detail]
 * @param {string} [e.userAgent]
 * @param {string} [e.ip]
 * @param {string} [e.country]
 */
export async function logAgentEvent(e) {
  const env = globalThis.process?.env || {}
  // Production sets only VITE_SUPABASE_URL; api/_lib/supabase.js falls back
  // the same way.
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key || env.AGENT_EVENTS_DISABLED === '1') return
  try {
    const row = {
      surface: e.surface,
      event: e.event || 'request',
      path: String(e.path || '').slice(0, 500),
      agent: e.who.agent,
      operator: e.who.operator || null,
      purpose: e.who.purpose || null,
      tool: e.tool || null,
      detail: e.detail || null,
      user_agent: e.userAgent ? String(e.userAgent).slice(0, 400) : null,
      ip_hash: await hashIp(e.ip),
      country: e.country || null,
    }
    const res = await fetch(`${url}/rest/v1/agent_events`, {
      method: 'POST',
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row),
    })
    if (!res.ok) console.warn('[agent_events] insert failed:', res.status)
  } catch (err) {
    console.warn('[agent_events] insert failed:', err?.message)
  }
}
