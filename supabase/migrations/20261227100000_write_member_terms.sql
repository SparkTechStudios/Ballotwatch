-- When members of Congress start and leave: one way to write it.
--
-- etl/memberTerms.ts compares member_congress_terms with the public list of
-- members and hands over what has to change as one plan. write_member_terms
-- applies that plan whole or not at all. It stops, and nothing is changed, when
--   the plan comes from an older copy of the list than the last one written,
--   a row is not as it was when the plan was made (another run was here), or
--   a new row is there already.
--
-- The trigger of migration 009 copies a member's newest row into politicians,
-- where the party is a word and not a letter and the district of a House member
-- is kept by the nightly import. These dates are no reason to touch that table,
-- so the trigger does nothing while this function writes. For every other
-- writer it works as before.
--
-- Changes no rows by itself. Release order: this migration, the first fill
-- (npx tsx etl/memberTerms.ts --sql), the deploy.

BEGIN;

CREATE OR REPLACE FUNCTION public.sync_politician_from_terms()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  most_recent_party    TEXT;
  most_recent_state    TEXT;
  most_recent_district TEXT;
  most_recent_chamber  TEXT;
BEGIN
  IF current_setting('ballotwatch.writing_member_terms', true) = 'on' THEN
    RETURN NEW;
  END IF;

  -- Resolve the most-recent term for this bioguide_id.
  -- Tie-break: highest congress, then latest term_start.
  SELECT party, state, district, chamber
    INTO most_recent_party, most_recent_state, most_recent_district, most_recent_chamber
  FROM member_congress_terms
  WHERE bioguide_id = NEW.bioguide_id
  ORDER BY congress DESC, term_start DESC
  LIMIT 1;

  -- Only update politicians if we resolved a most-recent term AND the
  -- politicians row already exists. Don't create politicians rows from this
  -- trigger — that's the ETL's job.
  IF most_recent_party IS NOT NULL THEN
    UPDATE politicians
    SET
      party      = most_recent_party,
      state      = most_recent_state,
      district   = most_recent_district,
      chamber    = most_recent_chamber,
      updated_at = NOW()
    WHERE id = NEW.bioguide_id;
  END IF;

  RETURN NEW;
END;
$$;

-- plan: {
--   "list_date": when the copy of the list was published,
--   "change": [{ "was": { congress, chamber, term_start, term_end, source },
--                "set": { term_start?, term_end?, source? }, "ids": [...] }],
--   "add": [{ bioguide_id, congress, chamber, state, district, party, term_start, term_end, source }]
-- }
CREATE OR REPLACE FUNCTION public.write_member_terms(plan jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  list_date TIMESTAMPTZ := (plan->>'list_date')::timestamptz;
  last_date TIMESTAMPTZ;
  wanted INTEGER;
  done INTEGER;
  added INTEGER;
BEGIN
  IF list_date IS NULL THEN
    RAISE EXCEPTION 'The plan does not say from when its list is. Nothing was changed.';
  END IF;
  PERFORM set_config('lock_timeout', '10s', true);
  -- Another run waits here until this one is over. Readers go on.
  LOCK TABLE public.member_congress_terms IN SHARE ROW EXCLUSIVE MODE;

  SELECT value::timestamptz INTO last_date FROM public.etl_metadata WHERE key = 'member_terms_list';
  IF list_date < last_date THEN
    RAISE EXCEPTION 'This list is from %, older than the one of % that was used last. Nothing was changed.', list_date, last_date;
  END IF;

  PERFORM set_config('ballotwatch.writing_member_terms', 'on', true);

  WITH wish AS (
    SELECT id, c->'was' AS was, c->'set' AS "set"
    FROM jsonb_array_elements(coalesce(plan->'change', '[]')) AS c, jsonb_array_elements_text(c->'ids') AS id
  ), written AS (
    UPDATE public.member_congress_terms t SET
      term_start = CASE WHEN w."set" ? 'term_start' THEN (w."set"->>'term_start')::date ELSE t.term_start END,
      term_end   = CASE WHEN w."set" ? 'term_end' THEN (w."set"->>'term_end')::date ELSE t.term_end END,
      source     = CASE WHEN w."set" ? 'source' THEN w."set"->>'source' ELSE t.source END,
      updated_at = now()
    FROM wish w
    WHERE t.bioguide_id = w.id AND t.congress = (w.was->>'congress')::int AND t.chamber = w.was->>'chamber'
      AND t.term_start = (w.was->>'term_start')::date
      AND t.term_end IS NOT DISTINCT FROM (w.was->>'term_end')::date
      AND t.source IS NOT DISTINCT FROM w.was->>'source'
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM wish), (SELECT count(*) FROM written) INTO wanted, done;
  IF done <> wanted THEN
    RAISE EXCEPTION '% of % rows are still as they were read. Nothing was changed.', done, wanted;
  END IF;

  INSERT INTO public.member_congress_terms (bioguide_id, congress, chamber, state, district, party, term_start, term_end, source)
  SELECT bioguide_id, congress, chamber, state, district, party, term_start, term_end, source
  FROM jsonb_to_recordset(coalesce(plan->'add', '[]'))
    AS r(bioguide_id text, congress int, chamber text, state text, district text, party text, term_start date, term_end date, source text);
  GET DIAGNOSTICS added = ROW_COUNT;

  -- The moment of the first fill is kept for its undo (etl/memberTerms.ts).
  INSERT INTO public.etl_metadata (key, value, updated_at)
  VALUES ('member_terms_list', list_date::text, now()), ('member_terms_first_fill', now()::text, now())
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  WHERE excluded.key = 'member_terms_list';

  PERFORM set_config('ballotwatch.writing_member_terms', 'off', true);
  RETURN done + added;
END;
$$;

REVOKE ALL ON FUNCTION public.write_member_terms(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.write_member_terms(jsonb) TO service_role;

COMMIT;
