-- Senate roll calls 165 to 192 (June 8 to 24, 2026) are stored twice for the
-- South Carolina seat: for Lindsey Graham (G000359), who held it, and for
-- Darline Graham (G000608), who took it on July 14. The copies agree in every
-- column. The Senate's own files name Lindsey Graham up to roll call 192 and
-- Darline Graham from roll call 195 on:
-- https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00192.xml
-- The repair in July (etl/repairGrahamVoteAttribution.ts) stopped at June 5. The
-- import has told the two apart since then, so it does not write these again.
--
-- Remove Darline Graham's 28 copies, all of them or none. A second run, or a
-- database without these votes, changes nothing.
--
-- To undo:
--   INSERT INTO public.votes (politician_id, bill_id, roll_call_id, position, voted_at, source_url)
--   SELECT 'G000608', bill_id, roll_call_id, position, voted_at, source_url FROM public.votes
--   WHERE politician_id = 'G000359'
--     AND roll_call_id IN (SELECT 'senate-119-2-' || n FROM generate_series(165, 192) AS n);
DO $$
DECLARE
  rolls TEXT[] := ARRAY(SELECT 'senate-119-2-' || n FROM generate_series(165, 192) AS n);
  removed INTEGER;
  kept INTEGER;
BEGIN
  DELETE FROM public.votes copy
  USING public.votes original
  WHERE copy.politician_id = 'G000608'
    AND copy.roll_call_id = ANY (rolls)
    AND original.politician_id = 'G000359'
    AND original.roll_call_id = copy.roll_call_id
    AND original.position = copy.position
    AND original.voted_at = copy.voted_at;
  GET DIAGNOSTICS removed = ROW_COUNT;

  SELECT count(*) INTO kept FROM public.votes
  WHERE politician_id = 'G000608' AND roll_call_id = ANY (rolls);

  IF removed NOT IN (0, 28) OR kept > 0 THEN
    RAISE EXCEPTION 'Expected 28 matching copies, found % and % others. Nothing was changed.', removed, kept;
  END IF;
END $$;
