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

async function findOwner(metadata, customer) {
  const { org_id: orgId, supabase_user_id: userId } = metadata
  const lookups = orgId ? [['organizations', 'id', orgId]]
    : userId ? [['profiles', 'id', userId]]
      : [['organizations', 'stripe_customer_id', customer], ['profiles', 'stripe_customer_id', customer]]
  for (const [table, column, value] of lookups) {
    const row = await run(supabaseAdmin.from(table).select('id, subscription_id').eq(column, value).maybeSingle())
    if (row) return { table, ...row }
  }
  return null
}

// Events can arrive late, twice or out of order, so none of them is taken at its word. Each one only says which
// subscription to look at: Stripe is asked how it stands now, and that is what gets saved.
async function syncSubscription(stripe, id, sessionMetadata = {}) {
  const checkedAt = new Date().toISOString()
  const subscription = await stripe.subscriptions.retrieve(id)
  const metadata = { ...sessionMetadata, ...subscription.metadata }
  const owner = await findOwner(metadata, subscription.customer)
  if (!owner) {
    console.error(`No account for Stripe subscription ${subscription.id}`)
    return
  }

  const status = STATUS[subscription.status] || 'inactive'
  // The end of an old subscription says nothing about the one that replaced it.
  if (status !== 'active' && owner.subscription_id && owner.subscription_id !== subscription.id) return

  const periodEnd = subscription.current_period_end ?? subscription.items?.data?.[0]?.current_period_end
  const row = {
    stripe_customer_id: subscription.customer,
    subscription_id: subscription.id,
    subscription_status: status,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    billing_checked_at: checkedAt,
    updated_at: new Date().toISOString(),
  }
  if (owner.table === 'organizations' && metadata.plan in MONTHLY_LIMITS) {
    row.plan = metadata.plan
    row.monthly_limit = MONTHLY_LIMITS[metadata.plan]
  }
  // Two events handled at once: the one that asked Stripe last wins.
  await run(supabaseAdmin.from(owner.table).update(row).eq('id', owner.id).or(`billing_checked_at.is.null,billing_checked_at.lte.${checkedAt}`))
  console.log(`Subscription ${subscription.id} is ${status} (${owner.table} ${owner.id})`)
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
    const object = event.data.object
    switch (event.type) {
      case 'checkout.session.completed':
        if (object.subscription) await syncSubscription(stripe, object.subscription, object.metadata || {})
        break
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await syncSubscription(stripe, object.id)
        break
      case 'invoice.payment_failed': {
        // Newer Stripe versions keep the subscription one level down.
        const id = object.subscription ?? object.parent?.subscription_details?.subscription
        if (id) await syncSubscription(stripe, id)
        break
      }
    }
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
