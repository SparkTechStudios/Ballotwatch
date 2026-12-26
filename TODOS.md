# TODOs

## Provision Upstash Redis for shared API rate limits
**Priority:** High
**Blocked by:** A Vercel Marketplace (or Upstash) account action by the owner
**Context:** Anonymous API access and free keys (shipped 2026-09-05) rate-limit per IP in `api/_lib/rateLimit.js`. Without `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` the counter is in-memory per function instance, so the limit is soft under Fluid Compute.
**What to do:** Add the Upstash Redis integration in the Vercel dashboard (Marketplace), which sets both env vars, then redeploy. No code change needed; `hasSharedStore()` flips to true. Since v0.7.0.0 this also covers the Congress.gov/FEC proxy (`api/_lib/proxyRoute.js`), whose per-IP budget protects the shared `CONGRESS_API_KEY` that the ETL and bill alerts also use.

## Rotate the Congress.gov and FEC API keys
**Priority:** High
**Blocked by:** Owner action at api.data.gov and in the Vercel dashboard
**Context:** Until v0.7.0.0 both keys were inlined into the public JS bundle (`VITE_CONGRESS_API_KEY`, `VITE_FEC_API_KEY`), so the current values are public. The proxy now reads them server-side only, but moving a leaked key protects nothing until it is replaced. The iOS app also embeds `CONGRESS_API_KEY` via `ios/scripts/make-secrets.sh`.
**What to do:** Issue new keys; set `CONGRESS_API_KEY` and `FEC_API_KEY` in Vercel; delete the `VITE_` names; give iOS its own key (or route iOS through `/api/proxy`); remove the `VITE_` fallbacks in `api/_lib/upstreamProxy.js` and `api/_lib/roster.js`.

## Serve the dynamic share image (`/api/og`)
**Priority:** P1
**Status:** Code done on feat/member-pages-seo; open until verified on a preview and in production.
**Context:** `api/og.jsx` returned Vercel's NOT_FOUND because the `.jsx` function is not built in this non-Next project. It is now `api/og.js` (no JSX, edge). Member and record pages use `/api/og?kind=record&id=ID` as `og:image` / `twitter:image`; `robots.txt` no longer disallows `/api/og`. `api/share.js` (bills) still uses the static `/congress.jpg`.
**What to do:** After deploy, `curl -I https://www.ballotwatch.io/api/og?kind=record&id=P000197` must be 200 `image/png`. If it is not, revert `recordOgImagePath` in `shared/memberRecord.js` to `/congress.jpg`. Then close this entry, and consider pointing `api/share.js` at `/api/og?bill=...`.

## Lazy-load routes and cut the main bundle under 250 KB gzip
**Priority:** P1
**Deferred from plan:** docs/designs/agent-front-door-and-tell-your-rep.md (Phase 3)
**Context:** The main chunk is ~343 KB gzip; every route, including the static privacy/terms pages, is imported eagerly in `src/App.jsx`.
**What to do:** Keep Landing and Footer eager; `React.lazy` the rest behind one `Suspense`; update App-level tests that render routes synchronously.

## Measure mobile LCP on production
**Priority:** P1
**Deferred from plan:** docs/designs/agent-front-door-and-tell-your-rep.md (Phase 3 success criterion: mobile LCP under 2.5 s)
**What to do:** Run a Lighthouse/field measurement on www.ballotwatch.io after the v0.7.0.0 deploy and record the number here.

## DC and territory ZIP lookups name the delegate
**Priority:** Medium
**Context:** A ZIP in DC, PR, GU, VI, AS or MP resolves no House district (only at-large states take the ZIP shortcut), so the landing lookup and Tell your rep find nobody there. `isDelegateJurisdiction()` in `shared/atLargeStates.js` exists but the ZIP path doesn't use it.

## Landing member lookup from Supabase, not the full Congress.gov roster
**Priority:** Medium
**Context:** The landing ZIP result and record links resolve names via `fetchAllMembersWithCache` (three serial proxy pages of ~540 members). A state-filtered `politicians` query would be one bounded request.

## Verify official contact URLs for Tell your rep
**Priority:** Medium
**Context:** `src/utils/contactUrl.js` assumes `<official site>/contact`; `CONTACT_URL_OVERRIDES` is empty. Some offices' forms live elsewhere, so some hand-off links may 404.
**What to do:** Check each current member's URL and fill the override map (or add a `politicians.contact_url` column populated by the ETL).

## Counsel review before office outreach
**Priority:** High
**Blocked by:** A political-law / congressional-ethics lawyer
**Context:** `/privacy` and `/terms` (v0.7.0.0) were written from the code, not reviewed by counsel. Office outreach must be a request to sponsor a House security review, never a free pilot (House Rule XXIV / Senate Rule XXXVIII). The House CWC vendor application is intentionally not filed until counsel reviews the plan.

## ~~Apply the anonymous-usage migration in production~~
**Status:** Done 2026-09-05. `20260905170000_anonymous_api_usage.sql` (creates the B2B API tables that had never existed in production) and `20260905190000_api_grants_hardening.sql` (column-level grants so a signed-in user cannot set their own plan) are applied to the linked project.

## One-off CRS summary and policy-area backfill across the archive
**Priority:** Medium
**Blocked by:** Nothing (v0.6.1.0 stopped the loader nulling these columns)
**Context:** Until v0.6.1.0 the daily loader read every existing bill in the run with one request (8,000+ ids); the server dropped it, the failure was ignored, and each run then wrote NULL over `crs_summary` and `policy_area` on every bill it touched. Production held 51 CRS summaries across 182,646 bills on 2026-09-06. The loader now reads per batch of 100 and fails closed (`mergeBillRow` in `etl/load.ts`), so a backfill will stick, but the daily CRS pass (`etl/fetchCRS.ts`, 50 bills per run, placeholder titles first) would take years to cover the archive on its own.
**What to do:** Run a one-off pass over the archive that fetches the CRS summary from `/bill/{congress}/{type}/{number}/summaries` and `policyArea` from the bill detail (the same two calls `fetchCRS.ts` makes), newest Congress first, inside the 5,000 requests/hour quota. Make it resumable and idempotent like `etl/repairPlaceholderTitles.ts` (call cap per run, stop on consecutive failures). Record `count(*) where crs_summary is not null` before and after, and spot-check that the daily run does not lower it again.

## Retention for anonymous api_usage rows
**Priority:** Medium
**Blocked by:** Nothing
**Context:** Anonymous API requests (shipped 2026-09-05) insert an `api_usage` row with `ip_hash` and `key_id = NULL`. Nothing deletes them, so the table grows with crawler traffic (up to 5,000 rows per IP per day). The hash is an HMAC keyed by `RATE_LIMIT_SALT`; set that secret in Vercel so it is not the development default.
**What to do:** Add a pg_cron job (or a step in the daily ETL) that deletes `api_usage` rows where `key_id IS NULL AND created_at < now() - interval '30 days'` in batches, and set `RATE_LIMIT_SALT` in the Vercel project.

## ~~ZIP-to-district crosswalk for the MCP find_representatives tool~~
**Status:** Done (2026-11-25). `find_representatives` returns every district holding 1% or more of a ZIP's land, and names smaller overlaps, from the Census Bureau's 119th Congressional District to ZCTA relationship file (`api/_lib/data/zipDistricts.js`, built by `scripts/build-zip-districts.mjs`), with the centroid path as fallback for ZIPs that have no Census area. Shares are of land area. The HUD crosswalk's residential ratios would be a better share and need a HUD API token; re-run the build script when the 120th Congress districts are published.

## Keep member_congress_terms current
**Priority:** High
**Blocked by:** Nothing
**Context:** `term_end` is null on every row of `member_congress_terms` (14,834 of 14,834 on 2026-11-25), and members sworn in mid-Congress have votes but no term row (4 on that date: G000607, W000832, G000608, B001328). Anything that reads "current members" from that table lists people who left (Vance and Rubio as senators, Sylvester Turner in TX-18) and misses their replacements. The MCP roster uses roll calls and Congress.gov for voting members. It still uses term rows for delegates and districts, and labels outgoing membership when a new Congress has incomplete records. The members index (`shared/membersIndex.js`, the "former" group) and `src/services/memberTerms.js` still trust `term_end`. `term_start` is the Congress's first day on every 119th-Congress row, so the record card says "Serving in the 119th Congress since: 2025-01-03" for a member sworn in later (Christian Menefee, February 2026); the MCP tools give the date only when the member's first vote is within 45 days of it.
**What to do:** In the daily ETL, upsert a term row for every member in the Congress.gov current-member list and set `term_end` (and `reason_for_end`) for members who drop off it. Then let `shared/membersIndex.js` use the same rule as `api/_lib/roster.js`, or the fixed column.

## Fill votes.bill_id from the roll call
**Priority:** Medium
**Blocked by:** Nothing
**Context:** `votes.bill_id` is null on rows whose roll call names a bill (`roll_calls.bill_id`), for example every row of `house-119-2-327` (H.R. 4464). The MCP tools now read the bill from the roll call (`rollCallContext` in `api/_lib/mcpTools.js`). The member page loader (`getMemberPage` in `api/_lib/pages.js`) still reads `votes.bill_id`, so those votes show a question such as "On Motion to Suspend the Rules and Pass" with no bill.
**What to do:** Backfill `votes.bill_id` from `roll_calls.bill_id` and set it in the loader, or read the bill through the roll call in `getMemberPage` and `getRecordPage`.

## Put the names back on the January 3, 2025 Speaker election
**Priority:** High, before January 3, 2027
**Context:** From 0.16.2.0 a vote for a person is stored with the name (`votes.candidate`, position `Candidate`). `house-119-1-2` was loaded before that, so its 434 rows still say "Not Voting" and each member's total has one missed vote too many. Until the repair runs, the pages say the names are not on record.
**What to do:** In this order: apply `supabase/migrations/20261226110000_named_ballots.sql`, deploy, then run `npx tsx --env-file=.env etl/repairSpeakerBallots.ts` (a look), the same with `--sql house-119-1-2`, apply the repair file it writes with `supabase db query --linked -f`, and take the look once more: it must find nothing to do. It also corrects those 434 members' totals. The open data follows with the next daily export. Then delete this entry. `unnamedAbsences` and `withoutUnnamed` in `shared/namedBallot.js`, which keep the totals right until then, can go too.

## A Senate roll call that cannot be read passes for a complete day
**Priority:** Low
**Context:** From 0.16.2.0 a House roll call or list that could not be read makes the nightly run fail and keeps the freshness marker where it was (`report.failed` in `etl/extractHouseVotes.ts`). The Senate reader (`extractSenateVotesFromXML`) only logs it.
**What to do:** Report both the same way.

## A member's vote history on the website ends at 500 votes
**Priority:** Medium
**Context:** `src/services/supabaseVotes.js` reads the newest 500 votes, and "Show more" in `VoteDashboard.jsx` only opens rows that are already there. On December 25, 2026, 422 of 434 House members had more than 500 votes in this Congress, so their older ones, the January 3, 2025 election of the Speaker among them, can be reached on the vote's own page but not from the member's.
**What to do:** Let "Show more" read the next page.

## The Senate import still reads an unknown answer as "Not Voting"
**Priority:** Low
**Context:** From 0.16.2.0 a House answer we do not know keeps the roll call out (`whyNotStored` in `etl/transform.ts`). The Senate reader in `etl/extractHouseVotes.ts` still turns every word it does not know into "Not Voting" before that check, for example "Present, Giving Live Pair" or an impeachment's "Guilty".
**What to do:** Pass the Senate's word through as it is, add the words it does use, and apply the same rule.

## roll_call_stats counts Senate independents as Democrats
**Priority:** Low
**Context:** `roll_call_stats` puts Angus King and Bernie Sanders in `dem_yea` / `dem_nay` (`senate-119-1-372`: dem 0-47, ind 0-0), while the one House independent is counted under `ind_*`. The vote page prints those columns as a party split. `get_roll_call` now counts the split from the member rows; `get_recent_votes` returns the tally only.
**What to do:** Decide whether the columns are party or caucus, compute them one way for both chambers, and label the vote page to match.

## List the MCP server in registries
**Priority:** Medium
**Blocked by:** The production deploy of `/mcp`
**Context:** Being wired in by name is how agents find the server. The official MCP registry, Smithery, and Glama are self-serve; the Anthropic connector directory requires partner review.
**What to do:** Submit `https://www.ballotwatch.io/mcp` with the tool list from `/llms.txt`; apply to the Anthropic directory and wait.

## Google Search Console: submit the generated sitemap
**Priority:** High
**Blocked by:** The production deploy
**Context:** `/sitemap.xml` is now generated from the database on the canonical domain. The old static file pointed at `politicalapp.vercel.app` and listed 26 URLs.
**What to do:** In Search Console, remove the old sitemap, submit `https://www.ballotwatch.io/sitemap.xml`, and record the indexed-page baseline in `docs/designs/agent-front-door-and-tell-your-rep.md`.

## Add unit tests for voting dashboard
**Priority:** Medium
**Blocked by:** Nothing (schema fix shipped)
**Context:** The voting dashboard (`VoteDashboard.jsx`) has 5+ distinct rendering states (loading, Supabase data with stats, fallback API data, empty, error) and zero test coverage. `supabaseVotes.js` has 3 query paths that return different shapes depending on which tables have data. One existing test file (`test/computeStats.test.ts`) covers party loyalty math. Vitest is configured but React Testing Library is not installed.
**What to do:** Install `@testing-library/react` and `@testing-library/jest-dom`. Write tests for `supabaseVotes.js` (mock Supabase client, verify all return paths) and `VoteDashboard.jsx` (mock data, verify each rendering state). Match existing test patterns in `test/`.

## ~~Create ETL GitHub Actions cron workflow~~
**Status:** Done — `.github/workflows/etl-daily.yml` exists with daily + weekly schedule.

## Monthly API rate limit counter reset
**Priority:** Low
**Blocked by:** Nothing (the `api_keys` table exists in production since v0.6.0.0)
**Context:** API keys track `monthly_count` for rate limiting. The auth middleware resets the count on first request of a new month (by checking `last_reset_at`), so this is not strictly blocking. But a pg_cron job or Supabase scheduled function would keep counts clean for the usage dashboard even when keys aren't actively used.
**What to do:** Add a pg_cron job: `UPDATE api_keys SET monthly_count = 0, last_reset_at = date_trunc('month', NOW()) WHERE last_reset_at < date_trunc('month', NOW())`. Schedule for 1st of each month at 00:00 UTC.

## API usage table partitioning
**Priority:** Low
**Blocked by:** Scale (not needed until 500K+ rows)
**Context:** The `api_usage` table grows with every API request. At scale (100K+ rows/month across all customers), the usage dashboard queries and the `idx_api_usage_key_date` index will slow down. Monthly partitioning keeps each partition small and allows easy cleanup of old data.
**What to do:** When table exceeds ~500K rows, convert to monthly range partitioning on `created_at`. Drop partitions older than 12 months unless customer contracts require longer retention.

## Automate AI Congress simulation via cron
**Priority:** Medium
**Blocked by:** First successful manual simulation run (validate output quality)
**Context:** The AI Congress simulation at `/api/simulation/run` currently requires manual triggering via `curl`. Once output quality is validated (interesting reasoning, credible vote tallies, not just "AI passes everything"), it should run automatically. The existing ETL pipeline in `.github/workflows/etl-daily.yml` is the pattern to follow.
**What to do:** Create `.github/workflows/ai-congress.yml` with a daily cron schedule (8 AM ET). The workflow calls `curl -X POST $VERCEL_URL/api/simulation/run -H "Authorization: Bearer $SIMULATION_API_KEY"`. Store `SIMULATION_API_KEY` in GitHub Actions secrets. Consider adding a weekly schedule initially instead of daily to limit cost.

## Add API endpoint tests
**Priority:** High
**Blocked by:** Nothing
**Context:** The B2B API (api/v1/*) has 12 endpoints. v0.6.0.0 added tests for the auth middleware, anonymous access, rate limiting, and free keys (`test/api/authAnonymous.test.js`, `rateLimit.test.js`, `keysFree*.test.js`, `v1MemberRoute.test.js`), but the endpoint response shapes still have no coverage. B2B customers depend on stable API contracts. ~40 test cases needed covering auth middleware (valid/invalid/revoked/rate-limited keys), all endpoint filters, pagination, 404s, and error responses. Vitest is configured.
**What to do:** Create test/api/ directory with auth.test.js, members.test.js, bills.test.js, votes.test.js, stats.test.js. Mock the Supabase admin client. Verify response shapes, status codes, and error handling for every endpoint.

## ~~Move client-side OpenAI calls behind an Edge Function~~
**Completed:** 2026-05-19 — all three browser-side OpenAI callers now route through Supabase Edge Functions: federal bill explanation via `explain-bill` (already done before this session), voting-pattern narration via `narrate-votes` (new), state-bill explainer via `explain-state-bill` (new). `VITE_OPENAI_API_KEY` is no longer read anywhere in `src/`. Per-IP rate limiting and origin checks were NOT implemented — that's a separate hardening pass once abuse signal appears. The interim safety net (a hard monthly spend cap on the OpenAI account) is still recommended.

## Committee votes coverage (phase-2 accountability surface)
**Priority:** Medium (after "go-to place" wedge ships)
**Blocked by:** (a) Wave 1-3 of the go-to-place plan shipping successfully, (b) research spike on committee-report PDF parsing feasibility
**Context:** Most bills die in committee, and committee votes are where real accountability lives — but they're invisible on every current tracker (GovTrack, Congress.gov surface them poorly). Deferred from the 2026-04-20 CEO review (`~/.gstack/projects/Shoberman2-politalapp/ceo-plans/2026-04-20-go-to-place-accountability.md`) because of real data-availability risk: Congress.gov committee data is inconsistent, many committee votes are voice votes with no individual record, and several sources are locked in committee-report PDFs. Strong journalist appeal when it works, but XL effort (human: ~6 weeks / CC+gstack: ~1-2 weeks) with meaningful schedule risk.
**What to do:** Phase 0: research spike — pick 3 committees, sample 1 month of activity, catalogue how many votes are roll calls vs voice vs unavailable. Phase 1: if signal is strong, build ETL for structured committee roll calls (easier subset). Phase 2: PDF parsing for committee reports + voice-vote annotation. Surface committee-level accountability ("Rep voted against bill in committee but for it on floor") as a differentiated editorial feature.

## Cross-rep procedural pattern stat
**Priority:** P2 (Medium)
**Blocked by:** "Explain procedural votes" plan shipping (creates the `roll_calls` table this depends on)
**Context:** Deferred cherry-pick from 2026-05-03 CEO review (`~/.gstack/projects/Shoberman2-politalapp/ceo-plans/2026-05-03-explain-procedural-votes.md`). Once procedural votes are classified and stored in `roll_calls`, compute per-rep procedural-vote behavior diffs vs. party median: e.g., "Senator X votes Yea on cloture 3% above party median" or "Rep Y votes to recommit 18% more than the House median." Reuses the voting-pattern analysis ranking pattern (deterministic computation, AI narration on top). Held out of the explain-procedural-votes scope because it's a standalone feature that overlaps the voting-pattern analysis surface — better as its own focused PR.
**What to do:** After `roll_calls` ships: (1) compute per-rep procedural vote stats grouped by `procedural_action` (cloture, motion-to-recommit, motion-to-table). (2) Compute party-median baseline. (3) Surface notable diffs (e.g., >2 std-dev) in the existing voting-pattern analysis section on PoliticianDetail, or as a new "Procedural behavior" stat block. (4) AI narration uses the same prompt safety guardrails as the procedural-vote narration. Effort: M (human ~1 week / CC ~2 hrs).

## Periodically re-narrate procedural votes after prompt improvements
**Priority:** P3 (Low)
**Blocked by:** "Explain procedural votes" plan shipping AND first meaningful prompt v2 iteration
**Context:** From 2026-05-03 CEO review L2 (operational debt). The `roll_calls.ai_explanation` is generated once per row with `generated_at` tracking. When the procedural narration prompt is improved meaningfully, older rows have stale narration. Without an explicit re-narrate path, only new roll calls benefit from prompt improvements.
**What to do:** Add a CLI flag to `etl/run.ts` or a separate `etl/renarrate.ts` script: `npm run etl:renarrate -- --since=YYYY-MM-DD` re-narrates all significant roll calls with `generated_at < since`, honoring the same per-run budget cap (3000 calls). Cheap to add (~50 lines) once the underlying enrichRollCalls.ts exists.

## Migrate touched JS service files to TypeScript
**Priority:** P3 (Low)
**Blocked by:** Nothing
**Context:** Surfaced in 2026-05-03 plan-eng-review of the procedural votes plan. The new `src/services/rollCalls.js` and the modified `src/services/supabaseVotes.js` carry implicit type contracts (the joined roll_call shape, the `significance_signals` JSONB shape, the glossary entry shape with `category` field) that would benefit from TypeScript types. Existing project convention is JS + JSDoc, so this is a deliberate deferred decision, not an oversight.
**What to do:** Convert `src/services/rollCalls.js`, `src/services/supabaseVotes.js`, and `src/data/proceduralGlossary.js` to `.ts`. Define shared `RollCall`, `SignificanceSignals`, `GlossaryEntry` types in `src/types/`. No runtime change. Effort: M (human ~6 hrs / CC ~30 min). Trigger: when adding new files to these services or after a roll_call-shape-related bug.

## Configure gstack design binary OPENAI_API_KEY
**Priority:** P3 (Low)
**Blocked by:** Nothing
**Context:** Surfaced in 2026-05-03 plan-design-review. The gstack `design` binary at `~/.claude/skills/gstack/design/dist/design` returned 401 when generating procedural-vote-card mockups. Without a working API key, /plan-design-review and /design-shotgun fall back to text-only review and lose the highest-leverage design tool (visual mockup generation, comparison boards, vision quality checks).
**What to do:** Run `~/.claude/skills/gstack/design/dist/design setup` to configure the OPENAI_API_KEY (or wherever the gstack designer reads its credentials). Verify with `~/.claude/skills/gstack/design/dist/design generate --brief "test card with red button" --output /tmp/test.png`. Effort: human ~5 min / CC ~2 min.

## Refresh district-lean data yearly
**Priority:** Low
**Blocked by:** Daily Kos Elections publishing new data (typically December of election years) AND the static data becoming stale enough to cause wrong "district mismatch" flags
**Context:** `src/data/districtLean2024.js` and `src/data/stateLean2024.js` were imported from Daily Kos Elections 2024 presidential-by-CD data. The "district-lean mismatch" dimension of the voting-pattern analysis (shipped 2026-04-17) uses these to detect when a rep voted against their district's partisan lean. Redistricting, special elections, and partisan drift will slowly decay accuracy starting around 2027. Likely fine until 2028 elections publish fresh data.
**What to do:** When 2028 or 2030 data is available: download the latest Daily Kos spreadsheet (CC BY-SA 4.0), regenerate the two JS files, bump the classifier's cache `schemaVersion` so in-flight caches recompute. Update attribution in UI methodology modal.

## Quarterly committee glossary review
**Priority:** P3 (Low)
**Blocked by:** First quarter after the bills-sponsor-and-routing PR ships
**Context:** From 2026-05-16 CEO review of the sponsor-search + legislative-path explainer. The new `etl/data/committees.ts` glossary is a hand-curated ~160-entry map of committees + subcommittees to one-sentence "what they do" glosses. Subcommittees rename, reorganize, and split every Congress. The runtime `unknown_committee_codes` table catches new codes encountered in the wild — but only quarterly review keeps the existing entries accurate.
**What to do:** Once per quarter: (1) `SELECT * FROM unknown_committee_codes ORDER BY occurrence_count DESC` — add the top entries to `committees.ts`. (2) Diff `committees.ts` against current House Rule X and Senate Rule XXV jurisdictions; update glosses that no longer match. (3) Confirm subcommittee codes are still valid; mark renamed ones. (4) Bump `methodology_version` on `committee_survival_stats` if the primary-committee attribution rules changed. Effort: human ~1 hour / CC ~10 min.

## Sponsor leaderboard page
**Priority:** P3 (Low)
**Blocked by:** Bills-sponsor-and-routing PR shipping (creates the `bills.sponsor_bioguide_id` data this depends on)
**Context:** Deferred from 2026-05-16 CEO review. Once sponsor data is persisted, a "top 10 most active sponsors on healthcare / defense / etc." page becomes possible. Helps non-expert users discover whose voices matter most on a topic they care about. Aggregates the per-rep sponsor counts (already on PoliticianDetail via D6) into a topic-pivoted leaderboard. Methodology disclosure required (bill count is a notoriously gamed metric — see [[sponsor-count-attackability]]).
**What to do:** New `/sponsors` page or extension to `/all`. Group `bills` by `policy_area` + `sponsor_bioguide_id`; rank by count. Include the same "median + methodology disclosure" framing from the sponsor activity badge (no percentile, no "effectiveness" implication). Effort: human ~3 days / CC ~30 min.

## Subscribe-to-sponsor notifications
**Priority:** P3 (Low)
**Blocked by:** Bills-sponsor-and-routing PR shipping AND any auth-tied notification primitive
**Context:** Deferred from 2026-05-16 CEO review. Users who care about a specific rep would value "notify me when Senator X introduces a new bill." Reuses the daily ETL detection of new bills + the sponsor data. Needs: an email-send primitive (Resend or Supabase Edge Function), a `sponsor_subscriptions(user_id, bioguide_id)` table, daily diff of new bills per subscribed sponsor. RSS feed alternative for users who don't want email.
**What to do:** Pick channel (email vs RSS vs both). Build the subscription table + UI on PoliticianDetail. Hook the daily ETL to emit notifications for new sponsored bills per subscriber. Effort: human ~1 week / CC ~2 hours.

## Phase 2 — full fate predictor (Approach C)
**Priority:** P2 (Medium)
**Blocked by:** Bills-sponsor-and-routing PR shipping AND enough live engagement data to know whether the survival-stat pill resonates (track via `feature_metrics.survival_pill_opened`)
**Context:** Deferred from 2026-05-16 CEO review per outside-voice tension D14. The bills-sponsor-and-routing PR ships a "taste" of fate prediction via the per-primary-committee survival stat on the status pill hover. Approach C is the full version: combine committee survival × sponsor track record × cosponsor breadth × amendment activity × time-since-referral into a single calibrated "% chance of advancing" forecast. The most attackable feature in the whole product if done badly. Needs methodology paper.
**What to do:** (1) Wait for engagement data on the survival pill (Q3 2026 likely). (2) If signal is strong, write a methodology white paper before code: feature engineering, train/test split (predict 119th from 117th+118th), calibration plot, comparison vs GovTrack prognosis. (3) Build the predictor as a periodically-recomputed score in a new `bill_predictions(bill_id, p_advance, model_version, computed_at)` table. (4) UI: replace the single-stat pill hover with a full "Forecast" subsection on BillDetail. Effort: human ~4-6 weeks / CC ~4-6 hours. Strong eval suite + bias audit mandatory.

## Senate desk drawer inscriptions (E2)
**Priority:** P3 (Low)
**Blocked by:** Historical Congress Chamber feature (2026-05-21 CEO plan) Phase 5 shipping AND engagement signal on the chamber chart
**Context:** Deferred during 2026-05-21 CEO review cherry-pick ceremony. Senators inscribe their names inside the desk drawer when they leave; Webster's desk has signatures going back nearly two centuries. Surfacing these — even just modern, photographable ones — turns the chamber chart from a civic-tech-novelty into an editorial artifact with a real "wow" moment. Sourcing risk: photo permissions, transcription accuracy, Senate Historical Office cooperation.
**What to do:** (1) Contact Senate Historical Office about permissions for desk-drawer photography. (2) Identify ~15 famous-desk photos already in public-domain Senate archives. (3) Build a `senate_desk_inscriptions(desk_id, bioguide_id, photo_url, transcription, year)` table. (4) Add inscription gallery to lineage panel. Effort: human ~1 week / CC ~45 min. High differentiation, real sourcing risk.

## Career arcs on PoliticianDetail (E5 — auto-follow-up from historical archive)
**Priority:** P2 (Medium)
**Blocked by:** Historical Congress Chamber Phase 1 (member backfill) landing in production
**Context:** Auto-follow-up from 2026-05-21 CEO review. Once `member_congress_terms` is populated, "plot every desk this senator sat in across their career, or for House: every term + party block, on a single chamber view" becomes a near-trivial extension. Sits naturally as a new section on `PoliticianDetail.jsx` between voting-pattern analysis and campaign finance. Strong editorial moment for senior members (Schumer, McConnell, Sanders, Leahy).
**What to do:** New `CareerArc` component reading from `member_congress_terms` + `senate_desk_assignments`. Render as a small chamber-shaped sparkline showing desks held across Congresses. Click any era to deep-link to that Congress's chamber view. Effort: human ~3 days / CC ~30 min.

## AI explanations for top-traffic historical bills (E7)
**Priority:** P2 (Medium)
**Blocked by:** Historical Congress Chamber Phase 2 (bill backfill) shipping AND 6-12 weeks of engagement signal showing which historical bills get traffic
**Context:** Deferred during 2026-05-21 CEO review cherry-pick ceremony. Approach B explicitly out-of-scoped AI explanations on all 280K-350K historical bills (~$500-$2000 OpenAI cost on bills with Pareto-distribution traffic). Selective approach: traffic-driven backfill of explanations for the top ~500 most-viewed historical bills after live signal exists. Reuses existing `bill_explanations` server-side cache pattern.
**What to do:** (1) Instrument `BillDetail.jsx` to record pageview counts per (bill, time-period) in a `bill_pageviews` rollup table. (2) Wait 6-12 weeks post-Phase-2 launch. (3) Run a one-shot `etl/backfillHistoricalExplanations.ts` that explains top-500 by traffic. Bounded cost: ~$15-50. (4) Optional: monthly cron to extend coverage as new bills accumulate traffic. Effort: human ~3 days / CC ~1 hr + ~$15-50 OpenAI.

## Extend Senate desk lineage beyond famous desks (full 100)
**Priority:** P3 (Low)
**Blocked by:** Historical Congress Chamber Phase 5 shipping AND Senate Historical Office data acquisition for non-famous desks
**Context:** Deferred during 2026-05-21 CEO review. The v1 lineage covers ~15 famous desks tracked by Senate Historical Office (Webster, Clay, candy desk, etc.). Extending to all 100 is purely additive but requires sourcing the historical occupant chain for the other 85 desks — typically requires per-Congress assignment-chart cross-referencing. With CC, this is mechanical but tedious.
**What to do:** (1) Cross-reference `senate_desk_assignments` rows by `desk_id` ordered by `congress` ASC. (2) Validate the lineage chain has no gaps where data exists. (3) Hand-curate gaps using public Senate Historical Office data. (4) Populate `senate_desk_lineage` for all 100 desks, not just the famous 15. Effort: human ~1 week / CC ~2 hrs (most work is data validation, not code).

## Photo coverage stretch for historical members
**Priority:** P3 (Low)
**Blocked by:** Historical Congress Chamber Phase 1 (member backfill) shipping AND engagement signal showing historical-member profiles get traffic worth the photo-sourcing effort
**Context:** Deferred during 2026-05-21 CEO review. Phase 1 of the historical archive ships with silhouette placeholders for the ~5-15% of historical members where Congress.gov returns no photo. This is the same problem recently addressed for current members (commits e0b5592, d1fbe3d), but historical coverage will be thinner. Stretch enhancement: scrape Wikipedia + Library of Congress Bioguide photos to fill gaps.
**What to do:** (1) Query for members with `photo_url IS NULL` in `members` after Phase 1. (2) For each, attempt: Library of Congress Bioguide API → Wikipedia (etiquette: low rate, attribution) → state-archive sources. (3) Validate license + add attribution metadata to a new `member_photo_source` column. (4) Surface attribution in the `MethodologyModal`. Effort: human ~1 week / CC ~3 hrs (most work is license validation + per-source rate-limit handling).

## Quarterly identity-reconciliation review (operational)
**Priority:** P3 (Low)
**Blocked by:** Historical Congress Chamber Phase 1 shipping
**Context:** From 2026-05-21 CEO review operational debt (Section 8 observability). The `member_reconciliation_log` table accumulates rows whenever the multi-source ETL hits a conflict between Congress.gov + GovInfo + Senate Historical Office data. Without quarterly review, conflicts pile up and silent data-drift sets in. Pattern matches the existing "Quarterly committee glossary review" TODO.
**What to do:** Once per quarter: (1) `SELECT * FROM member_reconciliation_log WHERE resolved = false ORDER BY occurrence_count DESC` — review top conflicts. (2) For each, decide: (a) update precedence rule, (b) hand-curate the canonical record, (c) escalate to feature-flag-off for that Congress's chart if structural. (3) Mark resolved with reason. Effort: human ~1 hour / CC ~10 min.

## Enable Google sign-in in Supabase
**Priority:** High
**Category:** Functional / configuration
**Blocked by:** A user-owned Google OAuth web client ID and client secret
**Context:** QA ISSUE-010 reproduced `400 Unsupported provider` from `/auth?next=/briefings`. The linked Supabase project is healthy, but its auth settings report `external.google=false`; no Google OAuth credentials are present locally or in Vercel.
**Repro:** Start the full stack with `npm run dev:fullstack`, open `/briefings`, choose `Send to Gmail`, and click `Continue with Google`.
**What to do:** Create or select a Google OAuth web client, authorize `https://dbtbmjjjcfwobhlicduk.supabase.co/auth/v1/callback`, add the local and production web origins, configure the client ID and secret in Supabase Auth, then enable Google. Confirm `npm run config:check` no longer warns and complete the browser sign-in flow. Before that, decide how a second person on a shared browser agrees to the terms: `bw-agreed-terms` (`src/components/Auth.jsx`) is kept per browser, so somebody new there could make an account with Google under "Sign in" without seeing them.

## Configure Gmail briefing delivery
**Priority:** High
**Category:** Functional / configuration
**Blocked by:** User-owned Google OAuth credentials and production secret values
**Context:** `npm run config:check:full` reports Gmail delivery as incomplete. The briefing schema migration is applied and core app configuration passes, but authorization and scheduled delivery cannot work without the server-only Gmail credentials.
**Repro:** Run `npm run config:check:full`.
**What to do:** Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_REDIRECT_URI`, `GMAIL_TOKEN_ENCRYPTION_KEY`, and `CRON_SECRET` in the appropriate local and Vercel environments. Register the exact callback URI, then verify connect, callback, encrypted token persistence, and a delivery run end to end.

## Configure Stripe subscriptions
**Priority:** High
**Category:** Functional / configuration
**Blocked by:** User-owned Stripe account keys, a Price, and a webhook endpoint
**Context:** `npm run config:check:full` reports subscriptions as incomplete. The webhook now verifies signatures from Vercel's raw Web Request body, but checkout and subscription lifecycle events cannot work without Stripe configuration.
**Repro:** Run `npm run config:check:full`.
**What to do:** Configure `VITE_STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_PRICE_ID`; register the production webhook endpoint; then verify checkout, signature validation, renewal, cancellation, and entitlement updates in Stripe test mode.

## Rotate the historically committed Congress.gov browser key
**Priority:** High
**Category:** Security / configuration
**Blocked by:** Access to the Congress.gov API account that owns the key
**Context:** QA removed checked-in Congress.gov fallback values from frontend and server code, and runtime configuration now requires environment-owned values. Because a key existed in repository history, removing the fallback does not revoke the historical credential. The current SPA calls Congress.gov directly, so `VITE_CONGRESS_API_KEY` is intentionally embedded in the browser and must be treated as public and quota-limited rather than as a server secret.
**Repro:** Inspect repository history for the removed non-empty Congress.gov fallback; do not print or reuse the value.
**What to do:** Revoke or rotate the key with Congress.gov, update the server and browser environment values, and confirm `npm run config:check`, build, and bill-loading smoke tests pass. Monitor the 5,000-request/hour quota. If the replacement must remain private, first proxy Congress.gov calls through a server route and remove `VITE_CONGRESS_API_KEY` from the frontend architecture.
**Update (2026-10-04):** The SPA now reads Congress.gov and OpenFEC through the server-side `/api/proxy/*` routes, so new builds no longer embed either key. Both keys shipped in earlier public bundles, so rotate the Congress.gov and FEC keys anyway, set the new values as `CONGRESS_API_KEY` and `FEC_API_KEY` in Vercel, then delete `VITE_CONGRESS_API_KEY` and `VITE_FEC_API_KEY` (the proxy reads them only as a fallback). `ios/scripts/make-secrets.sh` still reads the `VITE_` names from `.env` and needs updating when they go.
**Note (2026-08-06):** The iOS app deliberately does not commit this key. It reads `ios/BallotWatch/Secrets.plist`, which is gitignored and generated from `.env` by `ios/scripts/make-secrets.sh`; the app degrades to state-level display when the key is absent. Any rotation needs to reach that generator too, but nothing in `ios/` has to be scrubbed from history.

## Enable Supabase leaked-password protection
**Priority:** Medium
**Category:** Security / configuration
**Blocked by:** Supabase Auth dashboard access and any plan requirement for the setting
**Context:** The post-migration Supabase security advisor reports `auth_leaked_password_protection` as disabled. This does not block Google OAuth or core app startup, but password-based accounts do not receive the compromised-password check.
**Repro:** Run the Supabase security advisor for project `dbtbmjjjcfwobhlicduk`.
**What to do:** Enable leaked-password protection in Supabase Auth password-security settings, then rerun the security advisor and verify password sign-up/sign-in behavior.

## Bill Watch Alerts

### Add persisted Resend transport batching after measured queue pressure

**What:** Group frozen individual alert deliveries into persisted provider transport batches when production queue latency demonstrates the need.

**Why:** Resend accepts up to 100 distinct emails per batch request, but v1 deliberately keeps one provider idempotency identity per delivery for simpler reconciliation. A later transport-batch layer can increase throughput without weakening delivery identity.

**Context:** The 2026-07-20 engineering review selected adaptive rate-limited individual sends. Revisit only when the 95th-percentile pending age approaches the two-hour SLO or provider request limits materially delay delivery. The implementation must persist the transport-group UUID and frozen ordered membership, use one batch idempotency key, retain each email's `delivery_id` tag, split validation failures safely, and map returned provider IDs to local deliveries.

**Effort:** M
**Priority:** P3
**Depends on:** Bill Watch Alerts public launch and at least two weeks of queue-latency metrics

## ~~Montana is still treated as an at-large state in district.js~~
**Completed:** v0.6.0.0 (2026-09-05). `MT` removed from both `atLargeStates` lists in `src/services/district.js`.
**Priority:** High
**Category:** Data correctness
**Blocked by:** Nothing
**Context:** `src/services/district.js` (~line 110) lists `MT` in `atLargeStates`: `['AK','DE','MT','ND','SD','VT','WY']`. Montana gained a second seat in the 2022 reapportionment and has had MT-1 and MT-2 since January 2023, so every Montana ZIP resolves to district `"0"`, which matches no sitting member. Found 2026-08-06 while building the iOS app, where a lookup for 59801 (Missoula) rendered "Montana at-large" and listed both House members under a singular "Your representative" heading. Already fixed in the iOS port (`ios/BallotWatch/Services/DistrictLookup.swift`, covered by `testMontanaIsNotAtLarge`); the web app is unfixed.
**Repro:** Enter ZIP 59801 on the landing page. The result should resolve to MT-1.
**What to do:** Remove `'MT'` from `atLargeStates`. Correct list for the 119th Congress is `AK, DE, ND, SD, VT, WY`. The list is reapportionment-sensitive, so add a comment saying it needs review after every decennial census rather than leaving it to look static. Effort: human ~5 min / CC ~2 min.

## ETL extract failures are invisible to the run summary
**Priority:** Medium
**Blocked by:** Nothing
**Context:** `extractChamberVotes` in `etl/extractHouseVotes.ts` wraps its whole body in a try/catch that logs and returns `[]`. A total extraction failure therefore looks identical to "no votes in range" — the run still reports success. This is the shape that let the senator-lookup bug (Senate positions silently dropped, "Built lookup for 1 senators") sit unnoticed for months; v0.2.1.0 added a loud `logger.error` when the senator map comes back short, but a log line still does not fail the GitHub Actions run.
**What to do:** Thread an errors array (or return `{votes, errors}`) from `extractChamberVotes` up through `extractRecentVotes` into the ETL result, so extraction failures land in `result.errors` and the daily workflow reports failure. Keep partial success working — a failed Senate fetch should not discard House votes.

## Retire the caller-less state-bill AI backend
**Priority:** Low
**Blocked by:** Nothing
**Context:** v0.2.1.0 removed the unreachable state-bills frontend (`StateBillsPage`, `StateBillCard`, `StateDistrictSelector`, `services/stateBills.js`). Its backend is still deployed: the `explain-state-bill` Edge Function and the `state_bill_explanations` table from `supabase/migrations/007_ai_caches.sql`. Nothing calls either one now. The source was left in place deliberately so the repo does not diverge from what is actually deployed.
**What to do:** Decide whether the state-bills feature is coming back. If not: `supabase functions delete explain-state-bill`, remove `supabase/functions/explain-state-bill/`, and add a migration dropping `state_bill_explanations`. Never delete the original migration file — write a new one.
