# Data Sources

BallotWatch uses public civic data sources and records the source behind each
major feature. This page explains the current source map.

## Federal Legislation and Votes

Source: Congress.gov, House and Senate roll call feeds, and related official
legislative records.

Used for:

- Bills.
- Bill actions.
- Member sponsorship.
- Roll call votes.
- Vote positions.
- Committee routing where available.

Caveat: Official sources can change or correct records after initial publication.
The ETL is designed to update records idempotently. Every API response reports
`meta.data_updated_at` (the last successful ETL run), and single records carry
the official `source_url`.

Caveat: The roll-call feeds carry a bill's number but rarely its title or
introduced date. A bill first seen through a vote is stored under a stub title
(`HR 1`) with no `introduced_at` until the Congress.gov bill detail has been
fetched; the ETL never writes a stub over a real title, never guesses a date,
and its daily CRS pass fetches placeholder-titled bills first. Until then the
bill is left out of the sitemap, and it sorts last in the API's bill list and
search.

## Derived Fields

BallotWatch stores the record as ingested. One field is added when a page is
made: a roll call's result. The server, the website, the MCP tools and the open
data all take it from `api/_lib/rollCallResult.js`; the iPhone app follows the
same rule. The API and MCP tools label this field `result_derived`.

House: worked out from the question and the tally. Suspension of the rules and
veto overrides need two-thirds of those voting, everything else a simple
majority; a tie fails.

Senate: the outcome in the Senate's own vote lists
(`https://www.senate.gov/legislative/LIS/roll_call_lists/`), because a count
cannot say it. Passage and amendments sometimes need 60 votes by agreement, and
the Vice President can break a tie. `npm run data:senate-results` reads the
lists and writes `shared/senateResults.generated.js`, which records the last
roll call of each list and the day it was read. For a tie that succeeded it also
reads the vote's own record, to check that the Vice President broke it.

A Senate vote newer than those lists says only what its count proves:

- More no than yes: it failed.
- A yes majority on a nomination, or on cloture for one: it succeeded.
- 60 yes or more, or two-thirds for a veto override, a treaty, a constitutional
  amendment or suspending a rule: it succeeded.
- A tie: "Tied", with a link to the official record.
- Any other yes majority under 60: no result, only the count.

Caveat: The lists have to be read again after the Senate votes. Storing the
official result in the ETL would end that; see the roll-call result item in
`TODOS.md`.

## District Lookup

Source: U.S. Census Bureau district geocoding and congressional district data.

Used for:

- Address-to-district lookup.
- Representative matching.

Caveat: Redistricting, vacancies, and special elections can create temporary
ambiguity. BallotWatch should show source freshness where that matters.

## Campaign Finance

Source: Federal Election Commission data.

Used for:

- Campaign finance summaries.
- Donor and industry context.
- Money-vote comparison features.

Caveat: Finance records are not proof of causation. They provide context only.

## State Legislation

Source: LegiScan where configured.

Used for:

- State bill search and summaries.

Caveat: Coverage depends on API availability and project configuration.

## AI Summaries

Source: Structured bill and vote records, plus OpenAI-backed summarization where
enabled.

Used for:

- Plain-English bill explanations.
- Legislative-path narration.
- Voting-pattern narration.

Caveat: AI summaries are explanatory text. They do not replace source records.
