-- How each roll call ended, in the chamber's own word: "Passed", "Rejected",
-- "Agreed to". The nightly import fills it from the vote lists of the House
-- (Congress.gov) and the Senate, for every vote we hold (etl/load.ts,
-- saveOfficialResults). Until it has, the site says only what the count
-- proves (api/_lib/rollCallResult.js).
ALTER TABLE public.roll_calls ADD COLUMN IF NOT EXISTS official_result TEXT;

COMMENT ON COLUMN public.roll_calls.official_result IS
  'How the vote ended, in the chamber''s own word. Empty until the nightly import has read it.';
