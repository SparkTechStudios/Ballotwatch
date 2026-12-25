import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Billing against a small in-memory database and a pretend Stripe that knows how each subscription stands now.
const db = vi.hoisted(() => ({ organizations: [], profiles: [], broken: '', user: { id: 'user-1', email: 'me@example.com' } }))
const stripe = vi.hoisted(() => ({ subs: {}, event: null, sessions: [], beforeAnswer: null }))

vi.mock('@supabase/supabase-js', () => {
  const from = (table) => {
    const tests = []
    let changes = null
    const answer = () => {
      if (db.broken === table) return { data: null, error: { message: 'database is down' } }
      const rows = db[table].filter((row) => tests.every((t) => t(row)))
      if (changes) rows.forEach((row) => Object.assign(row, changes))
      return { data: rows, error: null }
    }
    const one = async () => {
      const { data, error } = answer()
      return { data: data?.[0] || null, error }
    }
    const q = {
      select: () => q,
      eq: (column, value) => (tests.push((row) => row[column] === value), q),
      or: (filter) => {
        const [, column, time] = filter.match(/^(\w+)\.is\.null,\1\.lte\.(.+)$/)
        tests.push((row) => row[column] == null || row[column] <= time)
        return q
      },
      update: (row) => ((changes = row), q),
      single: one,
      maybeSingle: one,
      then: (resolve) => resolve(answer()),
    }
    return q
  }
  return { createClient: () => ({ from, auth: { getUser: async () => ({ data: { user: db.user }, error: null }) } }) }
})

vi.mock('stripe', () => ({
  default: class {
    webhooks = { constructEvent: () => stripe.event }
    customers = { create: async () => ({ id: 'cus_new' }) }
    checkout = { sessions: { create: async (session) => (stripe.sessions.push(session), { url: 'https://checkout.example.com' }) } }
    subscriptions = {
      retrieve: async (id) => {
        const now = { id, customer: 'cus_1', current_period_end: 1800000000, metadata: {}, ...stripe.subs[id] }
        await stripe.beforeAnswer?.()
        return now
      },
    }
  },
}))

const send = async (type, object) => {
  stripe.event = { type, data: { object } }
  const { default: webhook } = await import('../../api/webhooks/stripe.js')
  return webhook.fetch(new Request('https://www.ballotwatch.io/api/webhooks/stripe', { method: 'POST', headers: { 'stripe-signature': 's' }, body: '{}' }))
}
const checkout = async (body) => {
  const { default: handler } = await import('../../api/checkout.js')
  return handler(new Request('https://www.ballotwatch.io/api/checkout', { method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify({ returnUrl: 'https://www.ballotwatch.io/x', ...body }) }))
}

beforeEach(() => {
  vi.resetModules()
  for (const [k, v] of Object.entries({
    SUPABASE_URL: 'https://db.example.com', SUPABASE_SERVICE_ROLE_KEY: 'service', VITE_SUPABASE_ANON_KEY: 'anon',
    STRIPE_SECRET_KEY: 'sk_test', STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_PRICE_PRO: 'price_pro', STRIPE_PRICE_ID: 'price_me',
  })) vi.stubEnv(k, v)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  Object.assign(db, { broken: '', organizations: [{ id: 'org-1', owner_id: 'user-1', stripe_customer_id: 'cus_1' }], profiles: [{ id: 'user-1', stripe_customer_id: 'cus_me' }] })
  Object.assign(stripe, { subs: {}, sessions: [], beforeAnswer: null })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the Stripe webhook', () => {
  it.each(['organizations', 'profiles'])('asks Stripe to send the event again when %s cannot be saved', async (table) => {
    stripe.subs.sub_1 = { status: 'active', customer: table === 'profiles' ? 'cus_me' : 'cus_1' }
    db.broken = table
    for (const [type, object] of [
      ['checkout.session.completed', { subscription: 'sub_1', metadata: table === 'profiles' ? { supabase_user_id: 'user-1' } : { org_id: 'org-1', plan: 'pro' } }],
      ['customer.subscription.updated', { id: 'sub_1' }],
      ['customer.subscription.deleted', { id: 'sub_1' }],
      ['invoice.payment_failed', { subscription: 'sub_1' }],
    ]) expect((await send(type, object)).status, type).toBe(500)
  })

  it('switches a personal plan on, and off again', async () => {
    stripe.subs.sub_1 = { status: 'active', customer: 'cus_me', metadata: { supabase_user_id: 'user-1' } }
    expect((await send('checkout.session.completed', { subscription: 'sub_1', metadata: { supabase_user_id: 'user-1' } })).status).toBe(200)
    expect(db.profiles[0]).toMatchObject({ subscription_status: 'active', subscription_id: 'sub_1', current_period_end: '2027-01-15T08:00:00.000Z' })
    stripe.subs.sub_1.status = 'canceled'
    await send('customer.subscription.deleted', { id: 'sub_1' })
    expect(db.profiles[0].subscription_status).toBe('canceled')
    expect(db.organizations[0].subscription_status).toBeUndefined()
  })

  it('goes by how the subscription stands now, whatever order the events come in', async () => {
    stripe.subs.sub_1 = { status: 'canceled', metadata: { org_id: 'org-1', plan: 'pro' } }
    await send('customer.subscription.deleted', { id: 'sub_1', status: 'canceled' })
    await send('customer.subscription.updated', { id: 'sub_1', status: 'active' })
    await send('checkout.session.completed', { subscription: 'sub_1', metadata: { org_id: 'org-1', plan: 'pro' } })
    expect(db.organizations[0].subscription_status).toBe('canceled')
  })

  it('an older answer never replaces a newer one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2027-01-01T00:00:00Z')
    stripe.subs.sub_1 = { status: 'past_due' }
    let nested = false
    stripe.beforeAnswer = async () => {
      if (nested) return
      nested = true
      vi.setSystemTime('2027-01-01T00:00:01Z')
      stripe.subs.sub_1 = { status: 'active' }
      await send('customer.subscription.updated', { id: 'sub_1' })
    }
    expect((await send('invoice.payment_failed', { subscription: 'sub_1' })).status).toBe(200)
    expect(db.organizations[0].subscription_status).toBe('active')
  })

  it('the end of an old subscription leaves the new one alone', async () => {
    stripe.subs = { old: { status: 'canceled' }, new: { status: 'active', metadata: { org_id: 'org-1', plan: 'pro' } } }
    await send('checkout.session.completed', { subscription: 'new', metadata: { org_id: 'org-1', plan: 'pro' } })
    await send('customer.subscription.deleted', { id: 'old' })
    expect(db.organizations[0]).toMatchObject({ subscription_id: 'new', subscription_status: 'active', plan: 'pro', monthly_limit: 100000 })
  })

  it.each([
    ['trialing', 'active'], ['past_due', 'past_due'], ['unpaid', 'inactive'], ['paused', 'inactive'], ['incomplete', 'inactive'], ['incomplete_expired', 'canceled'],
  ])('saves %s as %s, which the database accepts', async (status, saved) => {
    stripe.subs.sub_1 = { status }
    expect((await send('customer.subscription.updated', { id: 'sub_1' })).status).toBe(200)
    expect(db.organizations[0].subscription_status).toBe(saved)
  })

  it('reads a failed invoice in the older and the newer Stripe format, and skips one without a subscription', async () => {
    stripe.subs.sub_1 = { status: 'past_due' }
    await send('invoice.payment_failed', { customer: 'cus_1' })
    expect(db.organizations[0].subscription_status).toBeUndefined()
    await send('invoice.payment_failed', { parent: { subscription_details: { subscription: 'sub_1' } } })
    expect(db.organizations[0].subscription_status).toBe('past_due')
  })

  it('accepts an event about a customer it does not know', async () => {
    stripe.subs.sub_9 = { status: 'active', customer: 'cus_unknown' }
    expect((await send('customer.subscription.updated', { id: 'sub_9' })).status).toBe(200)
  })
})

describe('checkout', () => {
  it('writes the owner on the subscription too, so later events can find it', async () => {
    expect((await checkout({ orgId: 'org-1', plan: 'pro' })).status).toBe(200)
    expect(stripe.sessions[0].subscription_data.metadata).toEqual({ org_id: 'org-1', plan: 'pro' })
  })

  it('does not take payment when the customer could not be saved or read', async () => {
    db.broken = 'profiles'
    expect((await checkout({ plan: 'consumer' })).status).toBe(500)
    expect(stripe.sessions).toEqual([])
  })

  it('does not sell a second plan to an account that has one', async () => {
    db.organizations[0] = { ...db.organizations[0], subscription_id: 'sub_1', subscription_status: 'past_due' }
    expect((await checkout({ orgId: 'org-1', plan: 'pro' })).status).toBe(409)
    db.organizations[0].subscription_status = 'canceled'
    expect((await checkout({ orgId: 'org-1', plan: 'pro' })).status).toBe(200)
  })
})
