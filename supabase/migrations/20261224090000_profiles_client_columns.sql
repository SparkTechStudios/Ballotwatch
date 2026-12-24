-- People may edit their contact details, never their billing fields.
--
-- 20260628064820 granted table-wide INSERT and UPDATE on profiles to signed-in
-- users. On a database built from this folder, that includes
-- subscription_status, so an account could mark itself as paid. Production
-- already limits both to the columns below; this records the same rule here, so
-- a new, local or restored database gets it too. Billing fields are written by
-- the service role (api/webhooks/stripe.js, api/checkout.js). Idempotent.

REVOKE INSERT, UPDATE ON public.profiles FROM anon, authenticated;

DO $$
DECLARE
  editable text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position)
    INTO editable
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'profiles'
     AND column_name IN ('id', 'email', 'name', 'state', 'district', 'created_at', 'updated_at');

  EXECUTE format('GRANT INSERT (%1$s), UPDATE (%1$s) ON public.profiles TO authenticated', editable);
END $$;
