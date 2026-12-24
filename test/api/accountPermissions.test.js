import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// One tiny in-memory database behind every Supabase client these handlers create.
const db = vi.hoisted(() => ({ rows: {}, writes: [], failWrites: '', user: { id: 'user-1', email: 'me@example.com' } }))
const stripe = vi.hoisted(() => ({ customers: vi.fn(), sessions: vi.fn() }))

vi.mock('@supabase/supabase-js', () => {
  const table = (name) => {
    const filters = []
    const find = () => (db.rows[name] || []).find((row) => filters.every(([k, v]) => row[k] === v)) || null
    let write = null
    const q = {
      select: () => q,
      eq: (k, v) => (filters.push([k, v]), q),
      is: (k, v) => (filters.push([k, v]), q),
      single: async () => ({ data: find(), error: null }),
      maybeSingle: async () => ({ data: find(), error: null }),
      insert: (row) => ((write = { name, op: 'insert', row }), q),
      update: (row) => ((write = { name, op: 'update', row }), q),
      upsert: (row) => ((write = { name, op: 'upsert', row }), q),
      then: (resolve) => {
        if (!write) return resolve({ data: null, error: null })
        if (db.failWrites === name) return resolve({ data: null, error: new Error('database is down') })
        db.writes.push({ ...write, filters })
        const row = write.op === 'update' ? find() : null
        if (row) Object.assign(row, write.row)
        resolve({ data: row ? [row] : [], error: null })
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
    webhooks = { constructEvent: () => stripe.event }
    subscriptions = { retrieve: async () => ({ id: 'sub_1', current_period_end: 1800000000 }) }
  },
}))

const ENV = {
  SUPABASE_URL: 'https://db.example.com',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  VITE_SUPABASE_ANON_KEY: 'anon',
  STRIPE_SECRET_KEY: 'sk_test',
  STRIPE_PRICE_PRO: 'price_pro',
  STRIPE_PRICE_ID: 'price_consumer',
  STRIPE_WEBHOOK_SECRET: 'whsec_test',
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
  db.failWrites = ''
  stripe.customers.mockReset().mockResolvedValue({ id: 'cus_new' })
  stripe.sessions.mockReset().mockResolvedValue({ url: 'https://checkout.example.com' })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('checkout for an organization', () => {
  const checkout = async (orgId, plan = 'pro') => (await import('../../api/checkout.js')).default(post('/api/checkout', { plan, orgId, returnUrl: 'https://www.ballotwatch.io/api-keys' }))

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

  it('sells business plans to organizations and the consumer plan to people, never mixed up', async () => {
    db.rows.organizations = [{ id: 'org-1', owner_id: 'user-1', stripe_customer_id: 'cus_1' }]
    db.rows.profiles = [{ id: 'user-1', stripe_customer_id: 'cus_me' }]
    expect((await checkout(undefined, 'pro')).status).toBe(400)
    expect((await checkout('org-1', 'consumer')).status).toBe(400)
    expect(stripe.sessions).not.toHaveBeenCalled()
    expect((await checkout(undefined, 'consumer')).status).toBe(200)
    expect(stripe.sessions.mock.calls[0][0]).toMatchObject({ customer: 'cus_me', metadata: { supabase_user_id: 'user-1' } })
  })
})

describe('a paid plan', () => {
  const paid = async (metadata) => {
    stripe.event = { type: 'checkout.session.completed', data: { object: { metadata, customer: 'cus_1', subscription: 'sub_1' } } }
    const { default: webhook } = await import('../../api/webhooks/stripe.js')
    return webhook.fetch(new Request('https://www.ballotwatch.io/api/webhooks/stripe', { method: 'POST', headers: { 'stripe-signature': 's' }, body: '{}' }))
  }

  it.each([['starter', 10000], ['pro', 100000], ['enterprise', 0]])('%s gets its own monthly limit (0 means unlimited)', async (plan, limit) => {
    db.rows.organizations = [{ id: 'org-1' }]
    expect((await paid({ org_id: 'org-1', plan })).status).toBe(200)
    expect(db.writes[0]).toMatchObject({ name: 'organizations', row: { plan, monthly_limit: limit } })
  })

  it('asks Stripe to try again when a payment could not be recorded', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    db.rows.profiles = [{ id: 'user-1' }]
    db.failWrites = 'profiles'
    expect((await paid({ supabase_user_id: 'user-1' })).status).toBe(500)
    db.failWrites = ''
    expect((await paid({ supabase_user_id: 'nobody' })).status).toBe(500)
    expect((await paid({ supabase_user_id: 'user-1' })).status).toBe(200)
  })
})

describe('connecting Gmail', () => {
  const start = async (origin) => {
    const req = post('/api/briefings/gmail/start', { redirectTo: 'https://www.ballotwatch.io/briefings' })
    if (origin) req.headers.set('origin', origin)
    return (await import('../../api/briefings/gmail/start.js')).default(req)
  }
  const saved = (state) => ({ state, user_id: 'user-1', redirect_to: 'https://www.ballotwatch.io/briefings', created_at: new Date().toISOString(), consumed_at: null })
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

  it('works once per attempt', async () => {
    db.rows.civic_briefing_gmail_states = [saved('mine')]
    const [first, second] = [await callback('mine', 'bw_gmail_state=mine'), await callback('mine', 'bw_gmail_state=mine')]
    expect(first.headers.get('location')).toContain('gmail=connected')
    expect(second.headers.get('location')).toContain('gmail=error')
    expect(db.writes.filter((w) => w.name === 'civic_briefing_gmail_connections')).toHaveLength(1)
  })

  it('does not report success when the connection was not saved', async () => {
    db.rows.civic_briefing_gmail_states = [saved('mine')]
    db.failWrites = 'civic_briefing_gmail_connections'
    expect((await callback('mine', 'bw_gmail_state=mine')).headers.get('location')).toContain('gmail=error')
  })

  it('keeps the newer attempt alive when an older tab comes back', async () => {
    db.rows.civic_briefing_gmail_states = [saved('old'), saved('new')]
    const old = await callback('old', 'bw_gmail_state=new')
    expect(old.headers.get('location')).toContain('gmail=error')
    const done = await callback('new', 'bw_gmail_state=new')
    expect(done.headers.get('location')).toContain('gmail=connected')
    // Neither answer touches the cookie, so it doesn't matter which one arrives last.
    expect([old, done].map((r) => r.headers.get('set-cookie'))).toEqual([null, null])
  })

  it('says where to go when started on an address Google does not return to', async () => {
    const res = await start('https://preview-123.vercel.app')
    expect(res.status).toBe(400)
    expect((await res.json()).error.message).toContain('https://www.ballotwatch.io/briefings')
    expect(db.writes).toEqual([])
    expect((await start('https://www.ballotwatch.io')).status).toBe(200)
  })
})
