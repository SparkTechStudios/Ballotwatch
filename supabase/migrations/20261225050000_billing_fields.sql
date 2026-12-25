-- Billing fields the Stripe webhook and Civic Briefings already expect.
--
-- Production's profiles table never had them (only supabase/schema.sql does), so a paid personal plan could not have been
-- recorded. Run 20261224090000 first: until then signed-in people can write every column of their own profile, and
-- subscription_status would be one of them. This migration refuses to run without that.

DO $$ BEGIN
  IF has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.profiles', 'INSERT') THEN
    RAISE EXCEPTION 'Run 20261224090000_profiles_client_columns.sql first';
  END IF;
END $$;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT,
  ADD COLUMN IF NOT EXISTS subscription_status TEXT DEFAULT 'inactive',
  ADD COLUMN IF NOT EXISTS subscription_id TEXT,
  ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS billing_version INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.organizations
  ADD COLUMN IF NOT EXISTS billing_version INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.profiles.billing_version IS 'Goes up with every change to the plan. A change is only saved if nobody else made one since the account was read.';
COMMENT ON COLUMN public.organizations.billing_version IS 'Goes up with every change to the plan. A change is only saved if nobody else made one since the account was read.';

-- One Stripe customer belongs to one account.
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_stripe_customer ON public.profiles (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_organizations_stripe_customer ON public.organizations (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
