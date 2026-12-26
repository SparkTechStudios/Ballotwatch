-- Votes by name: the House elects its Speaker by calling out a person, not Yea
-- or Nay. votes.position could not hold that, so the January 3, 2025 election
-- (house-119-1-2) was loaded as 434 members "Not Voting".
--
-- Adds votes.candidate and a fifth position, 'Candidate'. Changes no rows:
-- etl/repairSpeakerBallots.ts does that. Release order: this migration, the
-- deploy, then the repair. The old site keeps working on the new table.
--
-- Everything is checked before anything is changed, in the same transaction,
-- while writers wait. Anything unexpected stops it, says why, and leaves the
-- table as it was. It replaces one thing: the check that lists the four
-- positions. Every other check, the row-level security, the policies, the
-- grants and the two public views stay exactly as they are
-- (test/etl/namedBallotsMigration.test.ts).
--
-- Safe to run twice: the second run changes nothing.

BEGIN;
SET LOCAL lock_timeout = '5s';
-- Writers wait until COMMIT, so the rows checked are the rows that stay.
-- Readers go on.
LOCK TABLE public.votes IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  four CONSTANT TEXT[] := ARRAY['Yea', 'Nay', 'Present', 'Not Voting'];
  five CONSTANT TEXT[] := four || 'Candidate'::TEXT;
  -- votes_candidate_check as Postgres prints it, without spaces and brackets.
  name_rule CONSTANT TEXT := 'CHECKCASEWHEN"position"=''Candidate''::textTHENcandidateISNOTNULLANDbtrimcandidate<>''''::textELSEcandidateISNULLEND';
  position_type TEXT;
  col RECORD;
  has_candidate BOOLEAN;
  listed RECORD;
  words TEXT[];
  problem TEXT;
BEGIN
  -- 1. The columns.
  SELECT format_type(a.atttypid, a.atttypmod) INTO position_type
  FROM pg_attribute a
  WHERE a.attrelid = 'public.votes'::regclass AND a.attname = 'position' AND NOT a.attisdropped;
  IF position_type IS DISTINCT FROM 'text' THEN
    RAISE EXCEPTION 'votes.position is %, not text. Nothing was changed.', COALESCE(position_type, 'missing');
  END IF;

  SELECT format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull, a.atthasdef INTO col
  FROM pg_attribute a
  WHERE a.attrelid = 'public.votes'::regclass AND a.attname = 'candidate' AND NOT a.attisdropped;
  has_candidate := FOUND;
  IF has_candidate AND (col.type <> 'text' OR col.attnotnull OR col.atthasdef) THEN
    RAISE EXCEPTION 'votes.candidate exists already, but not as we need it: % (not null: %, default: %). Expected text, null allowed, no default. Nothing was changed.',
      col.type, col.attnotnull, col.atthasdef;
  END IF;

  -- 2. Every position and candidate pair that is stored.
  EXECUTE format($q$
    SELECT string_agg(format('"%%s" with the name "%%s"', stored.position, stored.name), ', ')
    FROM (SELECT DISTINCT v.position, %s AS name FROM public.votes v) AS stored
    WHERE (CASE WHEN stored.position = 'Candidate'
      THEN stored.name IS NOT NULL AND btrim(stored.name) <> ''
      ELSE stored.position = ANY ($1) AND stored.name IS NULL END) IS NOT TRUE
  $q$, CASE WHEN has_candidate THEN 'v.candidate' ELSE 'NULL::TEXT' END)
  INTO problem USING four;
  IF problem IS NOT NULL THEN
    RAISE EXCEPTION 'votes holds rows that break the new rule: %. Fix those rows first. Nothing was changed.', problem;
  END IF;

  -- 3. The check to replace. Exactly one check may list positions, on that
  --    column alone: with the four words it is replaced, with our five it is
  --    ours and stays. Any other is not for us to drop.
  SELECT COUNT(*) AS n, MIN(con.conname) AS name, MIN(def.text) AS def,
    string_agg(con.conname || ' ' || def.text, '; ') AS found
  INTO listed
  FROM pg_constraint con, pg_get_constraintdef(con.oid) AS def(text)
  WHERE con.conrelid = 'public.votes'::regclass AND con.contype = 'c'
    AND def.text ~ '''(Yea|Nay|Present|Not Voting)''';
  IF listed.n <> 1 THEN
    RAISE EXCEPTION 'Expected one check on votes that lists the positions, found %: %. Nothing was changed.', listed.n, COALESCE(listed.found, 'none');
  END IF;
  words := ARRAY(SELECT m[1] FROM regexp_matches(listed.def, '''([^'']*)''', 'g') AS m);
  IF listed.def !~ '^CHECK \(\("position" = ANY \(ARRAY\[[^]]*\]\)\)\)( NOT VALID)?$'
    OR NOT ((words @> four AND words <@ four) OR (words @> five AND words <@ five))
  THEN
    RAISE EXCEPTION 'The check on votes.position is not the one this replaces: %. Nothing was changed.', listed.found;
  END IF;

  IF words @> five AND listed.name <> 'votes_position_check' THEN
    RAISE EXCEPTION 'The check on votes.position has our five words but another name: %. Nothing was changed.', listed.found;
  END IF;

  -- 4. The two names we are about to use.
  SELECT string_agg(con.conname || ' ' || pg_get_constraintdef(con.oid), '; ') INTO problem
  FROM pg_constraint con
  WHERE con.conrelid = 'public.votes'::regclass
    AND ((con.conname = 'votes_position_check' AND listed.name <> 'votes_position_check')
      OR (con.conname = 'votes_candidate_check'
        AND regexp_replace(pg_get_constraintdef(con.oid), '[\s()]|NOT VALID$', '', 'g') <> name_rule));
  IF problem IS NOT NULL THEN
    RAISE EXCEPTION 'Another constraint has a name we need: %. Nothing was changed.', problem;
  END IF;

  -- All is as expected. Now the change, leaving alone what is already there.
  IF NOT has_candidate THEN
    ALTER TABLE public.votes ADD COLUMN candidate TEXT;
    COMMENT ON COLUMN public.votes.candidate IS
      'The person this member named on a vote by name (the election of the Speaker), spelled as the Clerk prints it. Set exactly when position is Candidate.';
  END IF;
  IF words <@ four THEN
    EXECUTE format('ALTER TABLE public.votes DROP CONSTRAINT %I', listed.name);
    ALTER TABLE public.votes ADD CONSTRAINT votes_position_check
      CHECK (position IN ('Yea', 'Nay', 'Present', 'Not Voting', 'Candidate')) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint con
    WHERE con.conrelid = 'public.votes'::regclass AND con.conname = 'votes_candidate_check'
  ) THEN
    ALTER TABLE public.votes ADD CONSTRAINT votes_candidate_check
      CHECK (CASE WHEN position = 'Candidate' THEN candidate IS NOT NULL AND btrim(candidate) <> '' ELSE candidate IS NULL END) NOT VALID;
  END IF;
END $$;

COMMIT;

-- The rows were checked above and the two checks already guard new ones. This
-- only marks them as proven, apart, so that readers never wait for it.
BEGIN;
ALTER TABLE public.votes VALIDATE CONSTRAINT votes_position_check;
ALTER TABLE public.votes VALIDATE CONSTRAINT votes_candidate_check;
COMMIT;

NOTIFY pgrst, 'reload schema';
