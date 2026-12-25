import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Billing against a small in-memory database and a pretend Stripe that knows how each subscription stands now.
const db = vi.hoisted(() => ({ organizations: [], profiles: [], broken: '', user: { id: 'user-1', email: 'me@example.com' } }))
const stripe = vi.hoisted(() => ({ subs: [], sessions: [], customers: 0, event: null, beforeAnswer: null, clock: 0 }))

vi.mock('@supabase/supabase-js', () => {
  const from = (table) => {
    const tests = []
    let changes = null
    const answer = () => {
      if (db.broken === table) return { data: null, error: { message: 'database is down' } }
      const rows = db[table].filter((row) => tests.every((t) => t(row)))
      if (changes) rows.forEach((row) => Object.assign(row, changes))
      return { data: rows.map((row) => ({ ...row })), error: null }
    }
    const q = {
      select: () => q,
      eq: (column, value) => (tests.push((row) => row[column] === value), q),
      is: (column, value) => (tests.push((row) => (row[column] ?? null) === value), q),
      order: () => q,
      limit: () => q,
      update: (row) => ((changes = row), q),
      maybeSingle: async () => {
        const { data, error } = answer()
        return { data: data?.[0] || null, error }
      },
      single: async () => {
        const { data, error } = answer()
        return data?.length === 1 ? { data: data[0], error } : { data: null, error: error || { message: 'no row' } }
      },
      then: (resolve) => resolve(answer()),
    }
    return q
  }
  return { createClient: () => ({ from, auth: { getUser: async () => ({ data: { user: db.user }, error: null }) } }) }
})

// What Stripe's list calls give back: pages of at most 100, or all of them on request.
const pages = (rows, after) => ({
  autoPagingToArray: async () => { const all = rows.map((row) => ({ ...row })); await after?.(); return all },
  then: (resolve) => resolve({ data: rows.slice(0, 100) }),
})

vi.mock('stripe', () => ({
  default: class {
    webhooks = { constructEvent: () => stripe.event }
    customers = { create: async () => ({ id: `cus_new${++stripe.customers}` }) }
    checkout = {
      sessions: {
        create: async (params) => {
          const n = stripe.sessions.length + 1
          const session = { ...params, id: `cs_${n}`, status: 'open', created: ++stripe.clock, url: `https://checkout.example.com/${n}` }
          stripe.sessions.push(session)
          return { ...session }
        },
        list: ({ customer, status }) => pages(stripe.sessions.filter((s) => s.customer === customer && s.status === status).reverse()),
        retrieve: async (id) => ({ ...stripe.sessions.find((s) => s.id === id) }),
        expire: async (id) => {
          const session = stripe.sessions.find((s) => s.id === id)
          if (session.status !== 'open') throw new Error('Only open sessions can be expired')
          session.status = 'expired'
        },
      },
    }
    subscriptions = {
      list: ({ customer, status }) => pages(stripe.subs.filter((s) => s.customer === customer && status === 'all').reverse(), () => stripe.beforeAnswer?.()),
      cancel: async (id) => {
        const sub = stripe.subs.find((s) => s.id === id)
        if (sub.status === 'canceled') throw new Error('No such subscription')
        sub.status = 'canceled'
      },
    }
  },
}))

const ORG = { org_id: 'org-1', plan: 'pro' }
const ME = { supabase_user_id: 'user-1' }
const subscribe = (id, status, extra = {}) => {
  const sub = { id, status, customer: 'cus_1', created: ++stripe.clock, current_period_end: 1800000000, metadata: ORG, ...extra }
  stripe.subs.push(sub)
  return sub
}
const send = async (type, object = { customer: 'cus_1' }) => {
  stripe.event = { type, data: { object } }
  const { default: webhook } = await import('../../api/webhooks/stripe.js')
  return webhook.fetch(new Request('https://www.ballotwatch.io/api/webhooks/stripe', { method: 'POST', headers: { 'stripe-signature': 's' }, body: '{}' }))
}
const checkout = async (body = { orgId: 'org-1', plan: 'pro' }) => {
  const { default: handler } = await import('../../api/checkout.js')
  return handler(new Request('https://www.ballotwatch.io/api/checkout', { method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify({ returnUrl: 'https://www.ballotwatch.io/x', ...body }) }))
}
const claimFree = async () => {
  const { default: handler } = await import('../../api/keys/free.js')
  const res = { setHeader() {}, end() {} }
  await handler({ method: 'POST', headers: { authorization: 'Bearer t' } }, res)
  return res.statusCode
}
const openPages = () => stripe.sessions.filter((s) => s.status === 'open').map((s) => s.url)

beforeEach(() => {
  vi.resetModules()
  for (const [k, v] of Object.entries({
    SUPABASE_URL: 'https://db.example.com', SUPABASE_SERVICE_ROLE_KEY: 'service', VITE_SUPABASE_ANON_KEY: 'anon',
    STRIPE_SECRET_KEY: 'sk_test', STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_PRICE_PRO: 'price_pro', STRIPE_PRICE_STARTER: 'price_starter', STRIPE_PRICE_ID: 'price_me',
  })) vi.stubEnv(k, v)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})
  Object.assign(db, {
    broken: '',
    organizations: [{ id: 'org-1', owner_id: 'user-1', stripe_customer_id: 'cus_1', billing_version: 0 }],
    profiles: [{ id: 'user-1', stripe_customer_id: 'cus_me', billing_version: 0 }],
  })
  Object.assign(stripe, { subs: [], sessions: [], customers: 0, beforeAnswer: null, clock: 0 })
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the Stripe webhook', () => {
  it.each(['organizations', 'profiles'])('asks Stripe to send the event again when %s cannot be saved', async (table) => {
    subscribe('sub_1', 'active', { customer: 'cus_me', metadata: ME })
    db.broken = table
    for (const type of ['checkout.session.completed', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.payment_failed']) {
      expect((await send(type, { customer: 'cus_me' })).status, type).toBe(500)
    }
  })

  it('switches a personal plan on, and off again', async () => {
    const sub = subscribe('sub_1', 'active', { customer: 'cus_me', metadata: ME })
    expect((await send('checkout.session.completed', { customer: 'cus_me' })).status).toBe(200)
    expect(db.profiles[0]).toMatchObject({ subscription_status: 'active', subscription_id: 'sub_1', current_period_end: '2027-01-15T08:00:00.000Z' })
    sub.status = 'canceled'
    await send('customer.subscription.deleted', { customer: 'cus_me' })
    expect(db.profiles[0].subscription_status).toBe('canceled')
    expect(db.organizations[0].subscription_status).toBeUndefined()
  })

  it('goes by how the subscription stands now, whatever the event says', async () => {
    const sub = subscribe('sub_1', 'active')
    await send('checkout.session.completed')
    sub.status = 'canceled'
    await send('customer.subscription.deleted')
    await send('customer.subscription.updated', { customer: 'cus_1', status: 'active' })
    await send('checkout.session.completed')
    expect(db.organizations[0].subscription_status).toBe('canceled')
  })

  it('an older answer never replaces a newer one, also in the same millisecond', async () => {
    const sub = subscribe('sub_1', 'past_due')
    let nested = false
    stripe.beforeAnswer = async () => {
      if (nested) return
      nested = true
      sub.status = 'active'
      await send('customer.subscription.updated')
      expect(db.organizations[0].subscription_status).toBe('active')
    }
    expect((await send('invoice.payment_failed')).status).toBe(200)
    expect(db.organizations[0]).toMatchObject({ subscription_status: 'active', billing_version: 2 })
  })

  it('a late end of the old subscription does not stop the new one from being switched on', async () => {
    db.organizations[0] = { ...db.organizations[0], subscription_id: 'old', subscription_status: 'canceled' }
    subscribe('old', 'canceled')
    subscribe('new', 'active')
    let nested = false
    stripe.beforeAnswer = async () => {
      if (nested) return
      nested = true
      await send('customer.subscription.deleted')
    }
    expect((await send('checkout.session.completed')).status).toBe(200)
    expect(db.organizations[0]).toMatchObject({ subscription_id: 'new', subscription_status: 'active', plan: 'pro', monthly_limit: 100000 })
  })

  it('saves a new subscription that is already behind on payment, so nobody buys another', async () => {
    db.organizations[0] = { ...db.organizations[0], subscription_id: 'old', subscription_status: 'canceled' }
    subscribe('new', 'past_due')
    subscribe('old', 'canceled')
    await send('invoice.payment_failed')
    expect(db.organizations[0]).toMatchObject({ subscription_id: 'new', subscription_status: 'past_due' })
    expect((await checkout()).status).toBe(409)
  })

  it('the free plan someone took after canceling survives a repeated cancellation, also at the same moment', async () => {
    db.organizations[0] = { ...db.organizations[0], plan: 'pro', subscription_id: 'old', subscription_status: 'canceled', monthly_limit: 100000 }
    subscribe('old', 'canceled')
    let claimed
    stripe.beforeAnswer = async () => { claimed ??= await claimFree() }
    expect((await send('customer.subscription.deleted')).status).toBe(200)
    expect(claimed).toBe(200)
    await send('customer.subscription.deleted')
    expect(db.organizations[0]).toMatchObject({ plan: 'free', subscription_status: 'active', subscription_id: null, monthly_limit: 0 })
  })

  it('a cancellation seen before the activation was saved still counts', async () => {
    const sub = subscribe('sub_1', 'active')
    let nested = false
    stripe.beforeAnswer = async () => {
      if (nested) return
      nested = true
      sub.status = 'canceled'
      expect((await send('customer.subscription.deleted')).status).toBe(200)
    }
    expect((await send('checkout.session.completed')).status).toBe(200)
    expect(db.organizations[0].subscription_status).not.toBe('active')
  })

  it.each(['customer.subscription.paused', 'customer.subscription.resumed'])('follows %s', async (type) => {
    db.organizations[0].subscription_id = 'sub_1'
    subscribe('sub_1', type.endsWith('paused') ? 'paused' : 'active')
    await send(type)
    expect(db.organizations[0].subscription_status).toBe(type.endsWith('paused') ? 'inactive' : 'active')
  })

  it('finds the running subscription behind a hundred ended ones, and reports two that run at once', async () => {
    subscribe('sub_1', 'active')
    for (let i = 0; i < 100; i++) subscribe(`old_${i}`, 'canceled')
    expect((await send('customer.subscription.updated')).status).toBe(200)
    expect(db.organizations[0].subscription_id).toBe('sub_1')
    subscribe('sub_2', 'active')
    expect((await send('customer.subscription.updated')).status).toBe(500)
    expect(db.organizations[0].subscription_id).toBe('sub_2')
  })

  it('gives up, for Stripe to try again, when the account keeps changing', async () => {
    subscribe('sub_1', 'active')
    stripe.beforeAnswer = () => { db.organizations[0].billing_version++ }
    expect((await send('customer.subscription.updated')).status).toBe(500)
  })

  it.each([
    ['trialing', 'active'], ['past_due', 'past_due'], ['unpaid', 'inactive'], ['paused', 'inactive'], ['incomplete', 'inactive'], ['incomplete_expired', 'canceled'],
  ])('saves %s as %s, which the database accepts', async (status, saved) => {
    db.organizations[0].subscription_id = 'sub_1'
    subscribe('sub_1', status)
    expect((await send('customer.subscription.updated')).status).toBe(200)
    expect(db.organizations[0].subscription_status).toBe(saved)
  })

  it('accepts an event without a customer, or about one that is not ours', async () => {
    subscribe('sub_9', 'active', { customer: 'cus_unknown', metadata: {} })
    expect((await send('customer.subscription.updated', { customer: 'cus_unknown' })).status).toBe(200)
    expect((await send('invoice.payment_failed', {})).status).toBe(200)
  })

  it('reports someone who still pays for an account that is gone', async () => {
    db.organizations = []
    const sub = subscribe('sub_1', 'active')
    expect((await send('customer.subscription.updated')).status).toBe(500)
    sub.status = 'canceled'
    expect((await send('customer.subscription.deleted')).status).toBe(200)
  })
})

describe('checkout', () => {
  it('writes the plan on the subscription, where the webhook reads it', async () => {
    expect((await checkout()).status).toBe(200)
    expect(stripe.sessions[0].subscription_data.metadata).toEqual(ORG)
  })

  it('does not take payment when the customer could not be saved or read', async () => {
    db.broken = 'profiles'
    expect((await checkout({ plan: 'consumer' })).status).toBe(500)
    expect(stripe.sessions).toEqual([])
  })

  it('does not take payment for an account that is deleted meanwhile', async () => {
    db.organizations[0].stripe_customer_id = null
    const all = db.organizations
    let reads = 0
    Object.defineProperty(db, 'organizations', { configurable: true, enumerable: true, get: () => (reads++ ? [] : all) })
    const { status } = await checkout()
    Object.defineProperty(db, 'organizations', { configurable: true, enumerable: true, writable: true, value: [] })
    expect(status).toBe(500)
    expect(stripe.sessions).toEqual([])
  })

  it('does not sell a second plan to an account that has one', async () => {
    db.organizations[0] = { ...db.organizations[0], subscription_id: 'sub_1', subscription_status: 'past_due' }
    expect((await checkout()).status).toBe(409)
    db.organizations[0].subscription_status = 'canceled'
    expect((await checkout()).status).toBe(200)
  })

  it('two at once share one customer and one payment page', async () => {
    db.organizations[0].stripe_customer_id = null
    const answers = await Promise.all([checkout(), checkout()])
    expect(answers.map((r) => r.status)).toEqual([200, 200])
    expect(new Set(stripe.sessions.map((s) => s.customer))).toEqual(new Set([db.organizations[0].stripe_customer_id]))
    expect(openPages()).toHaveLength(1)
  })

  it('a later one closes the page of the earlier one', async () => {
    await checkout()
    const { url } = await (await checkout({ orgId: 'org-1', plan: 'starter' })).json()
    expect(openPages()).toEqual([url])
    expect(url).toBe('https://checkout.example.com/2')
  })

  it('two plans at once: only the page that stays open is handed out, for its own plan', async () => {
    const answers = await Promise.all([checkout(), checkout({ orgId: 'org-1', plan: 'starter' })])
    expect(openPages()).toHaveLength(1)
    const plan = stripe.sessions.find((s) => s.status === 'open').metadata.plan
    for (const [i, asked] of ['pro', 'starter'].entries()) expect(answers[i].status).toBe(asked === plan ? 200 : 409)
  })

  it('cancels a subscription whose first payment never went through, before selling another', async () => {
    const sub = subscribe('sub_1', 'incomplete')
    expect((await checkout()).status).toBe(200)
    expect(sub.status).toBe('canceled')
  })

  it('closes every older page, also more than a hundred', async () => {
    for (let i = 0; i < 101; i++) stripe.sessions.push({ id: `old_${i}`, customer: 'cus_1', status: 'open', created: 0, url: 'old' })
    expect((await checkout()).status).toBe(200)
    expect(openPages()).toHaveLength(1)
  })

  it('sells nothing when Stripe already has a payment the database has not heard of', async () => {
    await checkout()
    stripe.sessions[0].status = 'complete'
    subscribe('sub_1', 'active')
    expect((await checkout()).status).toBe(409)
    expect(openPages()).toEqual([])
  })
})
