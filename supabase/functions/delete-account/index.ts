// POST /functions/v1/delete-account
//
// Permanently deletes the signed-in user. App Store guideline 5.1.1(v)
// requires any app that lets people create an account to let them delete it
// from inside the app; the iOS client calls this from More > Account.
//
// Every user-owned table references auth.users or profiles ON DELETE CASCADE
// (profiles, organizations -> api_keys, watchlists, briefings, alerts), so
// deleting the auth user removes all of it. Everything the account has open at
// Stripe is closed first: payment pages, so nothing new can be paid, then
// subscriptions. If that fails the account is left intact, so nobody is billed
// for an account that no longer exists.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import Stripe from 'https://esm.sh/stripe@14?target=deno'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

const ENDED = new Set(['canceled', 'incomplete_expired'])

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) return json({ error: 'Unauthorized' }, 401)

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return json({ error: 'Unauthorized' }, 401)

    const admin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    const accounts = await Promise.all([
      admin.from('profiles').select('stripe_customer_id').eq('id', user.id),
      admin.from('organizations').select('stripe_customer_id').eq('owner_id', user.id),
    ])
    const customers: string[] = []
    for (const { data, error } of accounts) {
      if (error) throw error
      for (const row of data ?? []) if (row.stripe_customer_id) customers.push(row.stripe_customer_id)
    }

    if (customers.length > 0) {
      const stripeKey = Deno.env.get('STRIPE_SECRET_KEY')
      if (!stripeKey) {
        return json({ error: 'Your subscription could not be cancelled. Your account was not deleted.' }, 500)
      }
      const stripe = new Stripe(stripeKey, { apiVersion: '2023-10-16' })
      // Stripe is asked, not the database: a payment made a moment ago may not be in there yet.
      for (const customer of customers) {
        for await (const session of stripe.checkout.sessions.list({ customer, status: 'open', limit: 100 })) {
          await stripe.checkout.sessions.expire(session.id)
        }
        for await (const subscription of stripe.subscriptions.list({ customer, status: 'all', limit: 100 })) {
          if (!ENDED.has(subscription.status)) await stripe.subscriptions.cancel(subscription.id)
        }
      }
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id)
    if (deleteError) throw deleteError

    return json({ deleted: true })
  } catch (error) {
    console.error('delete-account failed', (error as Error)?.message)
    return json({ error: 'Your account could not be deleted. Please try again.' }, 500)
  }
})
