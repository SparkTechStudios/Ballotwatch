import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// One tiny in-memory database behind every Supabase client these handlers create.
const db = vi.hoisted(() => ({ rows: {}, writes: [], user: { id: 'user-1', email: 'me@example.com' } }))
const stripe = vi.hoisted(() => ({ customers: vi.fn(), sessions: vi.fn() }))

vi.mock('@supabase/supabase-js', () => {
  const table = (name) => {
    const filters = []
    const find = () => (db.rows[name] || []).find((row) => filters.every(([k, v]) => row[k] === v)) || null
    let write = null
    const q = {
      select: () => q,
      eq: (k, v) => (filters.push([k, v]), q),
      single: async () => ({ data: find(), error: null }),
      maybeSingle: async () => ({ data: find(), error: null }),
      insert: (row) => ((write = { name, op: 'insert', row }), q),
      update: (row) => ((write = { name, op: 'update', row }), q),
      upsert: (row) => ((write = { name, op: 'upsert', row }), q),
      then: (resolve) => {
        if (write) db.writes.push({ ...write, filters })
        resolve({ data: null, error: null })
      },
    }
    return q
  }
  return { createClient: () => ({ from: table, auth: { getUser: async () => ({ data: { user: db.user }, error: null }) } }) }
})

vi.mock('stripe', () => ({
  default: class {
    customers = { create: stripe.customers }
    checkout = { sessions: { create: stripe.sessions } }
  },
}))

const ENV = {
  SUPABASE_URL: 'https://db.example.com',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  VITE_SUPABASE_ANON_KEY: 'anon',
  STRIPE_SECRET_KEY: 'sk_test',
  STRIPE_PRICE_PRO: 'price_pro',
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
  GMAIL_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  VITE_PUBLIC_ORIGIN: 'https://www.ballotwatch.io',
}

const post = (path, body) =>
  new Request(`https://www.ballotwatch.io${path}`, {
    method: 'POST',
    headers: { authorization: 'Bearer token', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(() => {
  vi.resetModules()
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.rows = {}
  db.writes = []
  stripe.customers.mockReset().mockResolvedValue({ id: 'cus_new' })
  stripe.sessions.mockReset().mockResolvedValue({ url: 'https://checkout.example.com' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('checkout for an organization', () => {
  const checkout = async (orgId) => (await import('../../api/checkout.js')).default(post('/api/checkout', { plan: 'pro', orgId, returnUrl: 'https://www.ballotwatch.io/api-keys' }))

  it('refuses an organization the caller does not own, and touches nothing', async () => {
    db.rows.organizations = [{ id: 'org-2', owner_id: 'someone-else', stripe_customer_id: 'cus_theirs' }]
    const theirs = await checkout('org-2')
    const missing = await checkout('org-9')
    expect([theirs.status, missing.status]).toEqual([404, 404])
    expect(await theirs.text()).toBe(await missing.text())
    expect(stripe.customers).not.toHaveBeenCalled()
    expect(stripe.sessions).not.toHaveBeenCalled()
    expect(db.writes).toEqual([])
  })

  it('still works for the owner', async () => {
    db.rows.organizations = [{ id: 'org-1', owner_id: 'user-1', stripe_customer_id: null }]
    const res = await checkout('org-1')
    expect(res.status).toBe(200)
    expect(stripe.sessions.mock.calls[0][0]).toMatchObject({ customer: 'cus_new', metadata: { org_id: 'org-1', plan: 'pro' } })
    expect(db.writes).toMatchObject([{ name: 'organizations', op: 'update', row: { stripe_customer_id: 'cus_new' } }])
  })
})

describe('connecting Gmail', () => {
  const start = async () => (await import('../../api/briefings/gmail/start.js')).default(post('/api/briefings/gmail/start', { redirectTo: 'https://www.ballotwatch.io/briefings' }))
  const callback = async (state, cookie) =>
    (await import('../../api/briefings/gmail/callback.js')).default(
      new Request(`https://www.ballotwatch.io/api/briefings/gmail/callback?code=abc&state=${state}`, { headers: cookie ? { cookie } : {} }),
    )

  beforeEach(() => {
    db.rows.profiles = [{ id: 'user-1', subscription_status: 'active' }]
    global.fetch = vi.fn(async (url) =>
      Response.json(String(url).includes('userinfo') ? { email: 'me@gmail.com' } : { access_token: 'a', refresh_token: 'r', expires_in: 3600 }),
    )
  })

  it('saves the connection for the browser that started it', async () => {
    const started = await start()
    const cookie = started.headers.get('set-cookie')
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/Secure/)
    expect(cookie).toMatch(/SameSite=Lax/)
    const { state } = db.writes.find((w) => w.name === 'civic_briefing_gmail_states').row
    db.rows.civic_briefing_gmail_states = [{ state, user_id: 'user-1', redirect_to: 'https://www.ballotwatch.io/briefings', created_at: new Date().toISOString(), consumed_at: null }]

    const res = await callback(state, `theme=light; ${cookie.split(';')[0]}`)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain('gmail=connected')
    expect(res.headers.get('set-cookie')).toMatch(/bw_gmail_state=; .*Max-Age=0/)
    expect(db.writes.some((w) => w.name === 'civic_briefing_gmail_connections')).toBe(true)
  })

  it.each([['no cookie', ''], ['a cookie from another attempt', 'bw_gmail_state=other'], ['an empty cookie', 'bw_gmail_state=']])(
    'refuses a link opened in a different browser (%s)',
    async (_, cookie) => {
      db.rows.civic_briefing_gmail_states = [{ state: 'theirs', user_id: 'attacker', redirect_to: 'https://www.ballotwatch.io/briefings', created_at: new Date().toISOString(), consumed_at: null }]
      const res = await callback('theirs', cookie)
      expect(res.headers.get('location')).toContain('gmail=error')
      expect(global.fetch).not.toHaveBeenCalled()
      expect(db.writes).toEqual([])
    },
  )
})
