# ETL Pipeline Documentation

This document describes the Extract-Transform-Load (ETL) pipeline that syncs official U.S. congressional vote data from Congress.gov to Supabase.

## Architecture Overview

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Congress.gov  │────▶│     Extract     │────▶│    Transform    │────▶│      Load       │
│       API       │     │                 │     │                 │     │    (Supabase)   │
└─────────────────┘     └─────────────────┘     └─────────────────┘     └─────────────────┘
                                                                                │
                                                                                ▼
                                                                        ┌─────────────────┐
                                                                        │     Explain     │
                                                                        │ (AI, from text) │
                                                                        └─────────────────┘
```

## Data Flow

### 1. Extract Phase (`extractHouseVotes.ts`)

**Source**: Congress.gov API v3

**Endpoints Used**:
| Endpoint | Purpose |
|----------|---------|
| `GET /v3/vote/house/{congress}/{year}` | List House roll call votes |
| `GET /v3/vote/senate/{congress}/{year}` | List Senate roll call votes |
| `GET /v3/vote/{chamber}/{congress}/{year}/{rollNumber}` | Vote details |
| `GET /v3/vote/{chamber}/{congress}/{year}/{rollNumber}/positions` | Member vote positions |
| `GET /v3/bill/{congress}/{type}/{number}` | Bill details |
| `GET /v3/member` | Current member list |

**What Gets Extracted**:
- Roll call vote metadata (date, question, result)
- Individual member vote positions
- Associated bill information
- Member details (name, party, state, district)

### 2. Transform Phase (`transform.ts`)

Normalizes raw API data to our database schema.

**Field Mappings**:

#### Politicians Table
| API Field | DB Field | Transformation |
|-----------|----------|----------------|
| `member.bioguideId` | `id` | Direct (primary key) |
| `member.name` | `name` | Direct |
| `chamber` | `chamber` | Lowercase: 'house' or 'senate' |
| `member.state` | `state` | Uppercase 2-letter code |
| `member.district` | `district` | String or null (senators) |
| `member.party` | `party` | Normalized: 'Democrat', 'Republican', 'Independent' |
| (computed) | `photo_url` | `https://bioguide.congress.gov/bioguide/photo/{letter}/{bioguideId}.jpg` |

#### Bills Table
| API Field | DB Field | Transformation |
|-----------|----------|----------------|
| (computed) | `id` | `{congress}-{type}-{number}` e.g., "118-hr-1234" |
| `bill.title` | `title` | Direct; a vote-derived record carries a stub like `HR 1` until the bill detail is fetched |
| `bill.introducedDate` | `introduced_at` | ISO date string, or null until the bill files or the bill detail have it (never guessed) |
| (none) | `summary` | Not read or written any more. Until December 2026 it held summaries AI guessed from the title |
| (computed) | `source_url` | Congress.gov bill URL |

#### Votes Table
| API Field | DB Field | Transformation |
|-----------|----------|----------------|
| (auto) | `id` | Auto-increment |
| `member.bioguideId` | `politician_id` | Foreign key to politicians |
| (computed) | `bill_id` | Foreign key to bills (nullable) |
| `votePosition` | `position` | Normalized to: 'Yea', 'Nay', 'Present', 'Not Voting', or 'Candidate' for a vote by name |
| `votePosition` | `candidate` | Who the member named, as the Clerk spells it ("Johnson (LA)"); null unless `position` is 'Candidate' |
| `vote.date` | `voted_at` | ISO date string |
| (computed) | `source_url` | Official vote record URL |

**Vote Position Normalization**:
| Raw API Value | Normalized Value |
|---------------|------------------|
| "Yea", "Aye", "Yes" | "Yea" |
| "Nay", "No" | "Nay" |
| "Present", "P" | "Present" |
| "Not Voting", "NV", "Absent" | "Not Voting" |
| Any other answer when the question is the election of the Speaker | "Candidate", with the answer in `candidate` |
| Any other answer on any other question, or none | Never guessed: see below |

**A House roll call is stored right or not at all** (`whyNotStored` in
`transform.ts`). An answer we do not know, or an empty one, means the roll call
was misread, so none of it is stored. An election of the Speaker is also left
out when a voter cannot be placed, when a member has two answers, or when the
answers do not add up to the House Clerk's own totals (Congress.gov's, only
while the Clerk's file cannot be fetched). The log and the run's errors say why,
the run counts as failed, `last_successful_run` stays, and the next run reads
the roll call again. On the 745 House roll calls of the 119th Congress up to
December 2026 the Clerk used no other words than those above.

### 3. Load Phase (`load.ts`)

**Order of Operations** (respects foreign key constraints):
1. Upsert politicians
2. Upsert bills
3. Upsert votes

**Key Behaviors**:
- **Idempotent**: Running multiple times produces the same result
- **Preserves Official Summaries**: A stored `crs_summary` is kept when the incoming record has none
- **Preserves Real Titles and Dates**: A stub title (`HR 1`, `S 12`) from the vote feeds never overwrites a real title already stored, and a stored `introduced_at` is kept when the incoming record has none (`mergeBillRow` / `preferRealTitle`)
- **Batch Processing**: Records processed in batches of 100
- **Elections of the Speaker**: Each ballot is one insert, all rows or none. A ballot that is stored already is never added to: if it differs from what was read, the run reports it and leaves it alone. Who won is counted from these rows. `roll_calls.official_result` has Congress.gov's text for every such vote, "Elected Speaker Name", which names nobody
- **Error Handling**: Partial failures don't abort the entire load
- **Fails Closed**: Existing bill rows are read per batch of 100. If that read fails, the batch is inserted with `ON CONFLICT DO NOTHING` (new ids only, so roll calls and votes can still land) and the error is reported; nothing already stored is overwritten blind

### 4. CRS Phase (`fetchCRS.ts`)

Runs after the load inside `npm run etl`: up to 50 bills per run, 750ms between Congress.gov calls.

**Selection order** (`selectBillsToEnrich`): placeholder-titled bills first, newest Congress first, then rows missing `crs_summary`, `policy_area`, or `introduced_at`. A bill first seen through a roll call therefore gets its real title, introduced date, and policy area within a run or two instead of waiting behind the archive.

**Writes**: `crs_summary` from `/bill/{congress}/{type}/{number}/summaries` (most recent summary, HTML stripped); `title` (only when the stored one is a stub), `introduced_at`, and `policy_area` from `/bill/{congress}/{type}/{number}`.

### 5. Explanation Phase (`preWarmBillExplanations.ts`)

**Purpose**: Write the plain-English explanation of a bill before its first reader opens it.

- AI reads the bill's official text from Congress.gov (`shared/billExplainer.js`, which also names the model). Nothing is written from a title.
- One row per bill in `bill_explanations`, with what the AI read in `source_kind`. Facts and votes are never touched.
- The API's `summary` is the official CRS summary, otherwise the first sentence of this explanation, otherwise null (`api/_lib/billSummary.js`).
- Needs `OPENAI_API_KEY`. Without it the phase is skipped.

## Running the Pipeline

### Prerequisites

1. **Node.js 20+** installed
2. **Environment variables** configured (see `.env.example`)
3. **Supabase tables** created (see schema below)

### Local Execution

```bash
# Install dependencies
npm install

# Run full pipeline
npm run etl

# Dry run (preview without writing)
npm run etl:dry-run

# Verbose logging
npm run etl:verbose

# Fetch more history
npm run etl -- --days 30
```

## Repairing elections of the Speaker

Until 0.16.2 a vote for a person was stored as "Not Voting".
`etl/repairSpeakerBallots.ts` compares one election of the Speaker with the House
Clerk's record. It writes nothing to the database. With `--sql` it writes two
files: one gives each vote the name that member called out and takes the one
missed vote out of those members' `member_stats`, the other undoes that. Each is
one transaction, so all of it happens or none, and it stops when a row is not as
it was read. No file is written unless the Clerk's list, the stored votes and
the totals line up. Apply
`supabase/migrations/20261226110000_named_ballots.sql` and deploy first.

```bash
npx tsx etl/repairSpeakerBallots.ts --official house-119-1-2             # the Clerk's count, no database
npx tsx --env-file=.env etl/repairSpeakerBallots.ts                      # a look at house-119-1-2
npx tsx --env-file=.env etl/repairSpeakerBallots.ts --sql house-119-1-2  # write the two files here
supabase db query --linked -f speaker-repair-house-119-1-2.sql           # apply; keep speaker-undo-house-119-1-2.sql
npx tsx --env-file=.env etl/repairSpeakerBallots.ts                      # again: must find nothing to do
```

Only `house-119-1-2` is approved. For another election give its id for a look; to
write its files the owner has to approve it, and the command needs
`--also-approved`.

### Operator Scripts

`etl/repairPlaceholderTitles.ts` restores the real title, introduced date, and
policy area for bills whose title is a vote-feed stub (`HR 1`, `S 1582`) from
the Congress.gov bill detail endpoint. Idempotent; safe to re-run.

```bash
npx tsx etl/repairPlaceholderTitles.ts --dry-run    # list what would change
npx tsx etl/repairPlaceholderTitles.ts              # voted-on bills only (the pages that matter)
npx tsx etl/repairPlaceholderTitles.ts --all        # every placeholder-titled bill
npx tsx etl/repairPlaceholderTitles.ts --limit 500  # cap Congress.gov calls this run
```

Needs `CONGRESS_API_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY`. A run
makes at most 2,000 Congress.gov calls by default (the API allows 5,000 per
hour), stops after 10 consecutive failures, and a later run continues from
wherever the last one stopped. A bill that returns no title from Congress.gov
is logged and left as is. Run against production on 2026-09-06: 476 bills
restored.

`etl/repairVoteSourceUrls.ts` fixes stored roll-call source URLs. Before
October 2026, `getVoteSourceUrl` built House Clerk URLs
(`clerk.house.gov/Votes/{year}{roll}`) from the year the ETL ran, so a 2025
vote (119th Congress, session 1) loaded in 2026 linked to the 2026 roll call
with the same number. The URL now comes from congress + session (session 1 of
Congress N is the year `1789 + 2*(N-1)`, session 2 the year after) through one
helper, `officialRollCallUrl` in `api/_lib/rollCallResult.js`, which the ETL,
the open-data exporter, the API, and the app all call; never derive a record's
year from the clock. Senate URLs already carried congress and session and were
correct.

The script scans `votes` (the only table that stores a roll-call URL;
`roll_calls` and `roll_call_stats` have none) in id order, derives the correct
URL from `roll_call_id`, and rewrites only rows that differ. Rows already
correct and rows without a parseable `roll_call_id` are never touched.

```bash
npx tsx --env-file=.env etl/repairVoteSourceUrls.ts            # dry run (default): counts by chamber and session year, 5 samples
npx tsx --env-file=.env etl/repairVoteSourceUrls.ts --apply    # write, 200 ids per UPDATE
npx tsx --env-file=.env etl/repairVoteSourceUrls.ts --apply --batch-size 100 --after 123456  # smaller batches, resume after an id
```

Needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Each UPDATE is guarded
with `source_url <> expected`, so re-running is a no-op once everything is
fixed; progress lines print the last scanned id, and a failed batch names the
`--after` value to resume from. Server pages, `/api/v1`, MCP and the app
and the open-data export already derive the URL from the roll-call id, so the
repair is for the raw table and anything reading Postgres directly (and for
`persist_historical_roll_call`, which refuses to merge when a stored
`source_url` differs from the one passed in).

`etl/memberTerms.ts` keeps the dates in `member_congress_terms` right: since
when each member serves, and until when. They come from the public-domain list
of members at https://unitedstates.github.io/congress-legislators/ (no key).
One row per member, Congress, chamber and stretch of service; `term_end` stays
empty while the member serves. A row the list stands behind has
`congress_legislators` in `source`, and `shared/memberService.js` calls nobody
"serving" without it. The nightly run looks at the Congress that sits and the
one before it. The first fill is run by hand, and until it has run the nightly
run writes nothing:

```bash
npx tsx --env-file=.env etl/memberTerms.ts            # look: counts and examples per kind of change
npx tsx --env-file=.env etl/memberTerms.ts --sql      # and write three files here: the fill, its undo, the table as it was
supabase db query --linked -f member-terms-fill-….sql # apply it; then look again: nothing may be left
```

It needs `SUPABASE_URL` and any key that can read. Whatever changes, by hand or
at night, goes to the database as one plan, and the function
`write_member_terms` (migration 20261227100000) applies it whole or not at all.
The function refuses a list older than the last one written, and rows that are
not as they were read, so two runs at once cannot mix. Nothing deletes a row, a
row the list does not know keeps its dates, and a second run changes nothing.
The undo is for the hours after the fill: it takes out every row made since then
that the list stands behind, so run no other script that adds terms
(`etl/backfillHistorical.ts`) before you are sure of the fill.
No plan is written at all when the list cannot be read, does not say from when
it is, is too short, would end more terms than can be true, or would give more
than two people back a term that had ended (`reasonToStop`). When
Congress has just turned over (noon Eastern on January 3 of an odd year), run
"Daily ETL Pipeline" once by hand that afternoon and again that evening, so the
site does not have to wait for the next morning to say who serves.

The trigger `sync_politician_on_term_change` (migration 009) copies a member's
newest row into `politicians`, with a one-letter party and a district. It does
nothing while `write_member_terms` writes; for every other writer it works as
before.

`etl/deleteTitleGuesses.ts` helps to delete, once, what AI guessed from titles:
the `summaries` in `bills.summary` that a nightly step wrote until 0.16.4, and
the long `explanations` in `bill_explanations` that gpt-4o-mini wrote between May
and August 2026 (`prompt_version` 2). Our own code does not give them out any
more, whether they are still there or not.

```bash
# 1. A look: how many, and examples
npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries
# 2. The copy, and the SQL that deletes
npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries --save <folder> --expect <n>
# 3. A second copy, on another disk or in another folder
cp <folder>/title-summaries-<time>.json <another folder>
# 4. Delete them, and only when the copy still holds all of them. Never run the SQL without the check.
npx tsx etl/deleteTitleGuesses.ts summaries --check <folder>/title-summaries-<time>.json && supabase db query --linked -f <folder>/title-summaries-<time>.sql

# The way back: a look, then with --write
npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries --restore <file.json>
npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries --restore <file.json> --write
```

The script itself never deletes. The SQL keeps every other writer out while it
runs, compares the table with the fingerprint the copy had when it was saved,
and changes nothing when one letter differs. It cannot see the copy, though:
that is what `--check` is for, right before it. Deploy 0.16.4 first, and do not
do this while the daily run is going. Keep both copies: they are the only way
back. On December 25, 2026 there were 2,443 summaries, and up to 50 more for
each run of the old step since; there were 9,394 explanations, and nothing
writes such rows any more.

`etl/billFacts.ts` keeps the facts of every bill of this Congress right: title,
day of introduction, policy area, stage, sponsor, cosponsors and committees. They
come from the bill status files Congress publishes in bulk on
https://www.govinfo.gov/bulkdata/BILLSTATUS (free, no key), eight zips with one XML
file per bill. It reads one zip after another, compares each bill with the
database and writes only what differs. The nightly run does this for the Congress
that sits.

Two facts change in place, and a file can have them wrong for a long time: the title
and the stage. On December 25, 2026 the files of 1,137 bills were older than what
Congress.gov listed, one of them by 585 days. So the nightly run takes these two
from Congress.gov's own list (`listBills` in `extractIntroducedBills.ts`), and a
bill that is not in the list keeps what we have.

The first fill is run by hand, and until it has run the nightly run writes nothing.
It has no list, so it fills in a missing title or stage and leaves the others to the
next night:

```bash
npx tsx --env-file=.env etl/billFacts.ts                 # look: counts and examples per kind of change
npx tsx --env-file=.env etl/billFacts.ts --write         # save what it takes to undo to a file here, then write
npx tsx --env-file=.env etl/billFacts.ts --undo <file>   # take that back
```

Looking needs `SUPABASE_URL` and any key that can read; writing needs
`SUPABASE_SERVICE_ROLE_KEY`. Do not write while the daily run is going. It never
puts nothing in the place of a fact, and never touches a summary; a second run
changes nothing. It never deletes a row either.

Congress does correct its record: on December 18, 2025 H.R. 4935 got a cosponsor under
another member's name. So at night a stored cosponsor or committee that is not in the
bill's record in the files is a question to Congress.gov: step 7 below asks for that
bill again. When that is the same record (`updateDate`), read whole both times, and
does not have the row either, `takeOut` logs the row whole and deletes it. If Congress
changed the bill since the files were made, the row waits until they have caught up:
it can be what is new. A bill the files do not have yet, or whose record there is not
whole, is no question. If the files lack more than 50 rows at once, they are wrong and
nothing is asked or deleted. A bill row is never deleted, and in the first days of a
Congress the one before keeps what it has.

Every change moves the date of a bill's record (`updateDate`): it did for all 327
bills that changed between the files of December 25 and 26, 2026, and no date went
back. `etl_metadata` keeps, under `bill_dates_119`, the date of the record that each
bill's rows come from, from the files or from the API. A bill whose record in the
files is older than that is left as it is, and the API step asks for it. The dates
are written before the rows, half a millisecond early, and exactly once all rows are
there. So when a run breaks off, or a part of a bill could not be read, the same
record is still new to the next run, and an older one is not. A record in the files
or an answer of the API is such a part when it lacks what every bill has (a title, a
sponsor, a day of introduction, a date), when a list does not add up to
Congress.gov's own counts, or when an entry of it leaves something open that we take
from it, such as the day a member signed on. Then the API is asked for the bill again,
in the same night when it was the file. What such a list or entry leaves open changes
nothing that is stored. A committee we do not have yet gets what the import wrote
before December 2026 until then (`guess` in `billRows.ts`).

It stops with nothing written (`reasonToStop`) when a file is missing, cut
off, of another Congress or lacks more than a tenth of the bills we have had for
two weeks, when more than 25 bills would get another sponsor, and at night also when
it would write more than two busy weeks do (5,000 bills, 10,000 cosponsors, 2,000
committees). The log then says to run the look. A bill whose XML cannot be read, or
that has a date that does not exist, stays as it is and is named. More than ten in
one file, and the file is wrong.

A new Congress has no files in its first days, and small ones after that. For 60
days that is no error, and the API step brings every new bill. In the same 60 days
the nightly run goes on with the Congress before it, whose last bills become law in
January.

`etl/billRows.ts` has the one rule from Congress.gov's lists of committees and
cosponsors to our rows, for the files and the API alike. A committee keeps its
own row when it has subcommittees, `referred_at` is the day it got the bill (in
Washington), and `activity_type` is the last thing it did. A committee that only
held a hearing on a bill, or wrote a letter about it, never had it and gets no
row. In four bills of the 119th Congress a committee is named without any step,
because a subcommittee of it held a hearing: no row either. Those four are asked for
every night, since a lost list would look the same.

`etl/exportOpenData.ts` writes the open-data snapshot (CC0 1.0): members,
member terms, bills, cosponsors, roll calls, and votes as gzip CSV and NDJSON,
full archive plus the current Congress, with `manifest.json` and a
Frictionless `datapackage.json`. Read-only against Postgres; `--upload` writes
to the public Storage bucket `open-data` (created if missing) under `latest/`
and `YYYY-MM-DD/`, keeping 14 dated snapshots.

```bash
npx tsx etl/exportOpenData.ts                  # write ./dist-data only
npx tsx etl/exportOpenData.ts --upload         # and publish to Storage
npx tsx etl/exportOpenData.ts --out /tmp/od --congress 119
```

Needs `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` only.

### GitHub Actions (Automated)

The pipeline runs automatically:
- **Daily** at 6:00 AM UTC (7 days of history)
- **Weekly** on Sundays (30 days of history)
- **Open data** daily at 7:30 AM UTC (`open-data-export.yml`: export and publish
  the bulk files)

Manual trigger available in GitHub Actions with custom parameters.

**Daily run order and time limits** (`etl/run.ts`). The run is ordered by
what the site needs most, and every step that waits on Congress.gov or the AI
providers stops starting new work by a deadline:

1. Extract and transform the roll calls in the window. The House may use the
   first 60% of the 20-minute votes budget (`ETL_VOTES_BUDGET_MINUTES`,
   `HOUSE_SHARE_OF_VOTES_BUDGET`); the Senate, read from senate.gov, always
   gets the rest. No request starts and no failed request is retried after a
   chamber's deadline; a roll call cut off halfway is dropped whole, and the
   rest come with the next run.
2. Write them: politicians, the bills they name, roll calls, member votes.
3. Compute member and roll-call stats for those votes, then write
   `last_successful_run`.
4. Bring the dates in `member_congress_terms` in line with the public list of
   members (`memberTerms.ts`). A failure is a warning; the votes are already in.
5. Read Congress.gov's own list of the bills of the Congress that sits
   (`listBills` in `extractIntroducedBills.ts`): 88 requests in December 2026, about
   a minute, at most ten. On January 3 the run before noon is the last one for the
   old Congress.
6. Compare every bill with Congress's bill status files and write what differs
   (`billFacts.ts`), with the title and the stage from the list. It takes about a
   minute and may take ten. A failure is a warning. In the first 60 days of a
   Congress, steps 5 and 6 run again after step 7, for the Congress before it.
7. Bring what the files do not have yet (`extractIntroducedBills.ts`): the details,
   committees and cosponsors of the listed bills that are not in the files, every
   night until all of a bill has been read since it last changed. Bills of which
   something is missing come first, then the newest changes. In the first days of a
   Congress, and when step 6 failed, no bill is in the files. No new Congress.gov
   request starts after 25 minutes (`ETL_INTRO_BILLS_BUDGET_MINUTES`), and a failed
   request is not retried past it. Bills after the first 1,000 are written with
   what the list has. Last, a cosponsor or a committee goes that neither the files
   nor Congress.gov have any more.
8. CRS summaries, then explanation pre-warm (its own 17-minute budget).
   Neither starts a new bill after the job deadline, 50 minutes after the run
   began (`ETL_JOB_BUDGET_MINUTES`).

Each Congress.gov and senate.gov request gives up after 60 seconds
(`CONGRESS_REQUEST_TIMEOUT_MS` in `utils.ts`, `SENATE_REQUEST_TIMEOUT_MS` in
`extractHouseVotes.ts`), headers and body, instead of hanging until
Cloudflare answers 502. Work already running at
a deadline can finish after it; 15 minutes after the job deadline
(`WATCHDOG_GRACE_MINUTES`) the process ends itself with a log line, before
the workflow's `timeout-minutes` (75). The `--backfill-explanations` mode is
long by design and has no watchdog.
`ETL_TIME_LIMITS=off` turns every deadline and the watchdog off; the
600-day procedural backfill (`etl-procedural-backfill.yml`, 180-minute
limit) sets it. `retry()` asks again after its backoff wait, so no attempt
starts after a deadline that passed during the wait.

A roll call whose requests time out on every attempt counts as missing, the
same as one the deadline cut off, and so does a senator lookup that runs out
of time (without it Senate positions cannot be attributed).

`last_successful_run` in `etl_metadata` is written right after the stats,
when every roll call in the window was fetched and read right, and the votes
and their stats were saved without errors. Nothing after it (bills, CRS, AI,
pre-warm) can hold it back. A failed bills write or a vote fetch cut short by
its deadline still fails the workflow; a cut-short fetch, or a House roll call
left out because it was misread, also leaves the marker where it was, so the
site never calls a day complete while roll calls are missing.

On 2026-12-05 and 12-06 Congress.gov hangs stretched the bill listing from 5
minutes to 43 and both runs were cancelled at the old 60-minute limit. The
votes they had already fetched were never written, because the write came
after the bill listing.

A batch of bills is upserted in groups that share the same columns
(`groupByColumns` in `load.ts`). PostgREST fills a column a row lacks with
NULL, so a bill without a sponsor this run used to lose its stored sponsor
when it shared a batch with one that had one. A stage of `unknown` (no
recognizable latest action) is written only for a new bill, never over a
stored one.

Votes are insert-only, so a member's vote keeps the `bill_id` it was first
loaded with, while its roll call can name the bill on a later run. After the
votes load, `fillVoteBillIds` in `load.ts` copies each roll call's stored bill onto
its votes that have none (never over a vote's own bill). A failure there is
logged as a warning, because the API and `/mcp` already read the roll call's
bill.

## Database Schema

```sql
-- Politicians (members of Congress)
CREATE TABLE politicians (
  id TEXT PRIMARY KEY,          -- BioGuide ID (e.g., "A000360")
  name TEXT NOT NULL,
  chamber TEXT NOT NULL,        -- 'house' or 'senate'
  state TEXT NOT NULL,          -- Two-letter state code
  district TEXT,                -- Null for senators
  party TEXT NOT NULL,
  photo_url TEXT
);

-- Bills (legislation)
CREATE TABLE bills (
  id TEXT PRIMARY KEY,          -- e.g., "118-hr-1234"
  title TEXT NOT NULL,
  introduced_at DATE,
  summary TEXT,                 -- not used any more
  source_url TEXT NOT NULL
);

-- Votes (immutable facts)
CREATE TABLE votes (
  id BIGSERIAL PRIMARY KEY,
  politician_id TEXT NOT NULL REFERENCES politicians(id),
  bill_id TEXT REFERENCES bills(id),
  position TEXT NOT NULL,       -- 'Yea', 'Nay', 'Present', 'Not Voting', 'Candidate'
  candidate TEXT,               -- who was named, when position is 'Candidate'
  voted_at DATE NOT NULL,
  source_url TEXT NOT NULL,
  UNIQUE(politician_id, bill_id, voted_at)
);

-- Indexes for common queries
CREATE INDEX idx_votes_politician ON votes(politician_id);
CREATE INDEX idx_votes_bill ON votes(bill_id);
CREATE INDEX idx_votes_date ON votes(voted_at DESC);
CREATE INDEX idx_politicians_state ON politicians(state);
CREATE INDEX idx_politicians_chamber ON politicians(chamber);
```

## Frontend Queries

The ETL output supports these common frontend queries:

### Home Dashboard (User's Representatives)
```sql
-- Get user's House representative
SELECT * FROM politicians
WHERE chamber = 'house' AND state = $state AND district = $district;

-- Get user's Senators
SELECT * FROM politicians
WHERE chamber = 'senate' AND state = $state;
```

### Politician Profile (Recent Votes)
```sql
SELECT v.*, b.title, b.crs_summary
FROM votes v
LEFT JOIN bills b ON v.bill_id = b.id
WHERE v.politician_id = $politicianId
ORDER BY v.voted_at DESC
LIMIT 20;
```

### Search Politicians
```sql
SELECT * FROM politicians
WHERE name ILIKE $searchTerm
   OR state = $state
ORDER BY name;
```

## Troubleshooting

### Common Issues

**"No votes extracted"**
- Congress may not be in session
- Check the date range (default: 7 days)
- Verify CONGRESS_API_KEY is valid

**"Foreign key violation"**
- Ensure politicians/bills are loaded before votes
- Check for missing BioGuide IDs

**"Rate limit exceeded"**
- Congress.gov API has a 5 req/sec limit
- The ETL includes automatic rate limiting

### Logs

Enable verbose logging:
```bash
npm run etl -- --verbose
```

Or set environment:
```bash
export DEBUG=true
npm run etl
```

## API Rate Limits

| API | Limit | Handling |
|-----|-------|----------|
| Congress.gov | 5 req/sec | Built-in 200ms delay |
| OpenAI | Varies | A bill that fails waits for the next run; a refused key or quota ends the phase |
| Supabase | 1000 req/sec | Batch processing |

## Security Considerations

1. **Service Role Key**: Only used server-side, never exposed to frontend
2. **AI Prompts**: Designed to prevent vote fabrication
3. **Source URLs**: Every vote links to official government source
4. **No Data Inference**: Missing data is skipped, never guessed
