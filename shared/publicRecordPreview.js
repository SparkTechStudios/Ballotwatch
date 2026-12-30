// The protected QA preview can read the same public records as the live site
// without a service-role credential, Auth session, or mutation capability.
const PUBLIC_RECORD_TABLES = new Set([
  'politicians', 'member_congress_terms', 'member_stats', 'bills',
  'votes', 'roll_calls', 'roll_call_stats', 'bill_explanations', 'etl_metadata',
])

export function isPublicRecordPreview(env) {
  return env.VERCEL_ENV === 'preview' && env.VITE_BALLOTWATCH_READ_ONLY_PREVIEW === 'true'
}

export function publicRecordPreviewOptions(supabaseUrl, anonKey, fetchImpl = globalThis.fetch) {
  const origin = new URL(supabaseUrl).origin
  return {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      async fetch(input, init) {
        const url = new URL(input instanceof Request ? input.url : input, origin)
        const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
        const table = url.pathname.match(/^\/rest\/v1\/(?<name>[a-z_]+)$/)?.groups?.name
        if (url.origin !== origin || !PUBLIC_RECORD_TABLES.has(table) || !['GET', 'HEAD'].includes(method)) {
          return Response.json({ message: 'The preview only reads public congressional records.' }, { status: 403 })
        }
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
        headers.set('apikey', anonKey)
        headers.set('authorization', `Bearer ${anonKey}`)
        return fetchImpl(input, { ...init, headers, redirect: 'error' })
      },
    },
  }
}
