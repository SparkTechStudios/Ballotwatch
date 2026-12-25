-- Senate roll calls 165 to 192 (June 8 to 24, 2026) are stored twice for the
-- South Carolina seat: for Lindsey Graham (G000359), who held it, and for
-- Darline Graham (G000608), whose term began on July 13. Each pair has the same
-- position, date, bill and source. The Senate's own files name Lindsey Graham up
-- to roll call 192 and Darline Graham from roll call 195 on:
-- https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00192.xml
-- The repair in July (etl/repairGrahamVoteAttribution.ts) stopped at June 5. The
-- import has told the two apart since then, so it does not write these again.
--
-- Remove Darline Graham's 28 copies, all of them or none. A copy goes only if it
-- is still exactly the row listed here, and Lindsey Graham's row still says the
-- same. A second run, or a table without these votes, changes nothing.
--
-- To undo, run the 28 rows below after this line:
-- INSERT INTO public.votes (id, politician_id, bill_id, roll_call_id, position, voted_at, source_url, created_at) VALUES
DO $$
DECLARE
  removed INTEGER;
  kept INTEGER;
BEGIN
  WITH saved (id, politician_id, bill_id, roll_call_id, position, voted_at, source_url, created_at) AS (VALUES
    (922809, 'G000608', NULL, 'senate-119-2-165', 'Not Voting', DATE '2026-06-08', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00165.htm', TIMESTAMPTZ '2026-07-25T23:49:29.149817+00:00'),
    (922709, 'G000608', NULL, 'senate-119-2-166', 'Not Voting', '2026-06-09', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00166.htm', '2026-07-25T23:49:29.015964+00:00'),
    (1734291, 'G000608', NULL, 'senate-119-2-167', 'Not Voting', '2026-06-10', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00167.htm', '2026-07-27T19:55:34.461695+00:00'),
    (1734191, 'G000608', NULL, 'senate-119-2-168', 'Not Voting', '2026-06-10', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00168.htm', '2026-07-27T19:55:34.413299+00:00'),
    (922609, 'G000608', NULL, 'senate-119-2-169', 'Not Voting', '2026-06-10', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00169.htm', '2026-07-25T23:49:28.887456+00:00'),
    (1733991, 'G000608', NULL, 'senate-119-2-170', 'Not Voting', '2026-06-11', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00170.htm', '2026-07-27T19:55:34.321153+00:00'),
    (922509, 'G000608', NULL, 'senate-119-2-171', 'Not Voting', '2026-06-11', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00171.htm', '2026-07-25T23:49:28.762295+00:00'),
    (922409, 'G000608', NULL, 'senate-119-2-172', 'Yea', '2026-06-15', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00172.htm', '2026-07-25T23:49:28.633905+00:00'),
    (922309, 'G000608', '119-sjres-190', 'senate-119-2-173', 'Nay', '2026-06-16', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00173.htm', '2026-07-25T23:49:28.504916+00:00'),
    (922209, 'G000608', '119-sjres-172', 'senate-119-2-174', 'Nay', '2026-06-16', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00174.htm', '2026-07-25T23:49:28.390406+00:00'),
    (922109, 'G000608', '119-hr-6644', 'senate-119-2-175', 'Yea', '2026-06-16', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00175.htm', '2026-07-25T23:49:28.266574+00:00'),
    (1733391, 'G000608', NULL, 'senate-119-2-176', 'Yea', '2026-06-17', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00176.htm', '2026-07-27T19:55:34.040488+00:00'),
    (1733291, 'G000608', NULL, 'senate-119-2-177', 'Yea', '2026-06-17', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00177.htm', '2026-07-27T19:55:33.989559+00:00'),
    (1733191, 'G000608', NULL, 'senate-119-2-178', 'Yea', '2026-06-17', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00178.htm', '2026-07-27T19:55:33.940153+00:00'),
    (922009, 'G000608', NULL, 'senate-119-2-179', 'Nay', '2026-06-17', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00179.htm', '2026-07-25T23:49:28.125122+00:00'),
    (921909, 'G000608', '119-hr-6644', 'senate-119-2-180', 'Yea', '2026-06-18', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00180.htm', '2026-07-25T23:49:27.993676+00:00'),
    (921809, 'G000608', NULL, 'senate-119-2-181', 'Yea', '2026-06-18', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00181.htm', '2026-07-25T23:49:27.871799+00:00'),
    (921709, 'G000608', '119-hr-6644', 'senate-119-2-182', 'Not Voting', '2026-06-22', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00182.htm', '2026-07-25T23:49:27.758603+00:00'),
    (1732691, 'G000608', NULL, 'senate-119-2-183', 'Not Voting', '2026-06-23', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00183.htm', '2026-07-27T19:55:33.694188+00:00'),
    (921609, 'G000608', NULL, 'senate-119-2-184', 'Nay', '2026-06-23', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00184.htm', '2026-07-25T23:49:27.632189+00:00'),
    (1732491, 'G000608', NULL, 'senate-119-2-185', 'Yea', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00185.htm', '2026-07-27T19:55:33.604759+00:00'),
    (1732391, 'G000608', NULL, 'senate-119-2-186', 'Yea', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00186.htm', '2026-07-27T19:55:33.554467+00:00'),
    (1732291, 'G000608', NULL, 'senate-119-2-187', 'Yea', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00187.htm', '2026-07-27T19:55:33.507628+00:00'),
    (1732191, 'G000608', NULL, 'senate-119-2-188', 'Yea', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00188.htm', '2026-07-27T19:55:33.459469+00:00'),
    (1732091, 'G000608', NULL, 'senate-119-2-189', 'Yea', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00189.htm', '2026-07-27T19:55:33.409592+00:00'),
    (921509, 'G000608', '119-sjres-196', 'senate-119-2-190', 'Nay', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00190.htm', '2026-07-25T23:49:27.497846+00:00'),
    (921409, 'G000608', NULL, 'senate-119-2-191', 'Yea', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00191.htm', '2026-07-25T23:49:27.376332+00:00'),
    (921309, 'G000608', '119-sjres-185', 'senate-119-2-192', 'Nay', '2026-06-24', 'https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00192.htm', '2026-07-25T23:49:27.238653+00:00')
  )
  DELETE FROM public.votes copy
  USING saved, public.votes original
  WHERE (copy.id, copy.politician_id, copy.bill_id, copy.roll_call_id, copy.position, copy.voted_at, copy.source_url, copy.created_at)
      IS NOT DISTINCT FROM (saved.id, saved.politician_id, saved.bill_id, saved.roll_call_id, saved.position, saved.voted_at, saved.source_url, saved.created_at)
    AND original.politician_id = 'G000359'
    AND (original.bill_id, original.roll_call_id, original.position, original.voted_at, original.source_url)
      IS NOT DISTINCT FROM (copy.bill_id, copy.roll_call_id, copy.position, copy.voted_at, copy.source_url);
  GET DIAGNOSTICS removed = ROW_COUNT;

  SELECT count(*) INTO kept FROM public.votes
  WHERE politician_id = 'G000608'
    AND roll_call_id IN (SELECT 'senate-119-2-' || n FROM generate_series(165, 192) AS n);

  IF removed NOT IN (0, 28) OR kept > 0 THEN
    RAISE EXCEPTION 'Expected the 28 copies as listed, found % and % others. Nothing was changed.', removed, kept;
  END IF;
END $$;
