import Stripe from 'stripe'
import { supabaseAdmin } from '../_lib/supabase.js'
import { getHeader, readTextBody } from '../_lib/request.js'

const MONTHLY_LIMITS = { starter: 10000, pro: 100000, enterprise: 0 } // 0 = unlimited

// Stripe has more states than the database keeps (organizations_subscription_status_check).
const STATUS = {
  active: 'active',
  trialing: 'active',
  past_due: 'past_due',
  canceled: 'canceled',
  incomplete_expired: 'canceled',
}

// Every read and write goes through here. A failed one must fail the webhook, so Stripe sends the event again.
async function run(query) {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data
}

const RUNNING = { active: 2, past_due: 1 }

// Checkout saves the customer on the account before anyone can pay, so it always leads back to one.
async function findOwner(customer) {
  for (const table of ['organizations', 'profiles']) {
    const row = await run(supabaseAdmin.from(table).select('id, subscription_id, billing_version').eq('stripe_customer_id', customer).maybeSingle())
    if (row) return { table, ...row }
  }
  return null
}

// Events can arrive late, twice or out of order, so none of them is taken at its word. Each one only says which
// customer to look at: Stripe is asked for all their subscriptions as they stand now, and the one that counts is saved.
async function syncCustomer(stripe, customer) {
  // The account is read before Stripe is asked, and only written if nobody else wrote it in between. Otherwise this
  // starts over, so an older answer can never replace a newer one.
  for (let attempt = 0; attempt < 5; attempt++) {
    const owner = await findOwner(customer)
    const all = await stripe.subscriptions.list({ customer, status: 'all', limit: 100 }).autoPagingToArray({ limit: 10000 })
    const running = all.filter((sub) => RUNNING[STATUS[sub.status]])
    if (!owner) {
      // Somebody else's customer is none of our business. Ours, still paying for an account that is gone, is: failing
      // here makes Stripe report it.
      if (running.some(({ metadata }) => metadata?.org_id || metadata?.supabase_user_id)) {
        throw new Error(`Stripe customer ${customer} pays for an account that no longer exists`)
      }
      return
    }

    // One that runs before one that ended, then the newest.
    const [subscription] = all
      .map((sub) => ({ ...sub, saved: STATUS[sub.status] || 'inactive' }))
      .sort((a, b) => (RUNNING[b.saved] || 0) - (RUNNING[a.saved] || 0) || b.created - a.created)
    if (!subscription) return

    const row = { billing_version: owner.billing_version + 1 }
    // When nothing runs and nothing is on file, the account may be on the free API plan, which Stripe knows nothing
    // about. Only the version goes up then, so that an older answer still on its way is not saved after this.
    if (RUNNING[subscription.saved] || owner.subscription_id) {
      const periodEnd = subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end
      Object.assign(row, {
        subscription_id: subscription.id,
        subscription_status: subscription.saved,
        current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      const { plan } = subscription.metadata || {}
      if (owner.table === 'organizations' && plan in MONTHLY_LIMITS) {
        row.plan = plan
        row.monthly_limit = MONTHLY_LIMITS[plan]
      }
    }
    const saved = await run(supabaseAdmin.from(owner.table).update(row).eq('id', owner.id).eq('billing_version', owner.billing_version).select('id'))
    if (saved.length) {
      console.log(`Subscription ${subscription.id} is ${subscription.saved} (${owner.table} ${owner.id})`)
      // Checkout prevents this. If it happens anyway, somebody has to pay one back: let Stripe report it.
      if (running.length > 1) throw new Error(`Stripe customer ${customer} pays for ${running.length} subscriptions at once`)
      return
    }
  }
  throw new Error(`The account of ${customer} kept changing`)
}

async function route(req) {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  const signature = getHeader(req, 'stripe-signature')
  if (!signature) {
    return new Response('Missing signature', { status: 400 })
  }

  const stripeSecret = process.env.STRIPE_SECRET_KEY
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET
  if (!stripeSecret || !webhookSecret) {
    return new Response('Stripe webhook is not configured', { status: 500 })
  }

  const stripe = new Stripe(stripeSecret, {
    apiVersion: '2023-10-16',
  })

  const body = await readTextBody(req)

  let event
  try {
    event = stripe.webhooks.constructEvent(body, signature, webhookSecret)
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message)
    return new Response(`Webhook Error: ${err.message}`, { status: 400 })
  }

  console.log(`Processing Stripe event: ${event.type}`)

  try {
    const { customer } = event.data.object
    const about = event.type.startsWith('customer.subscription.') || ['checkout.session.completed', 'invoice.payment_failed'].includes(event.type)
    if (about && customer) await syncCustomer(stripe, customer)
  } catch (err) {
    console.error('Error processing webhook:', err)
    return new Response(`Webhook handler error: ${err.message}`, { status: 500 })
  }

  return new Response(JSON.stringify({ received: true }), {
    headers: { 'Content-Type': 'application/json' },
  })
}

export default {
  fetch(request) {
    return route(request)
  },
}
