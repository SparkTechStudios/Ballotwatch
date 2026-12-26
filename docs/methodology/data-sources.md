# Data Sources

BallotWatch uses public civic data sources and records the source behind each
major feature. This page explains the current source map.

## Federal Legislation and Votes

Source: Congress.gov, House and Senate roll call feeds, and related official
legislative records.

Used for:

- Bills.
- Bill actions.
- Roll call votes.
- Vote positions.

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

## Sponsors, Cosponsors and Committees

Source: the bill status files Congress publishes in bulk on
[govinfo.gov](https://www.govinfo.gov/bulkdata/BILLSTATUS), free, several times a
day, made from the data behind Congress.gov.

Used for, on every bill since the 119th Congress (January 2025):

- The sponsor and the cosponsors, with the day each signed on or withdrew.
- The committees and subcommittees it went to, when, and what they did last.
- The day of introduction and the policy area.

The title and the stage come from Congress.gov's own list of bills. They change, and
the files can be behind: on December 26, 2026 the record of 180 bills was, half of
them by two months or more.

Every night `etl/billFacts.ts` compares each bill of the Congress that sits with
both and writes what differs. It fills gaps and corrects. It remembers how new the
record of each bill was and never goes back to an older one. What changed since the
files saw it comes from the Congress.gov API the same night
(`etl/extractIntroducedBills.ts`). A cosponsor or a committee that Congress has taken
off a bill goes when the files and the API have the same record of the bill, and
neither has it any more.

Caveat: the day a committee got a bill is the day in Washington. A committee that
only held a hearing on a bill is not listed. Bills of earlier Congresses have a
title, a date and a stage here, and no sponsor. Six numbers of the 119th Congress
are set aside for the leaders and were never used (H.R. 6, 9, 11, 13, 16 and 19).
The files leave them out, so they have no sponsor here.

## When Members Serve

Source: [congress-legislators](https://github.com/unitedstates/congress-legislators),
a public-domain list that volunteers keep up to date.

Used for:

- The first and last day of every member's service since 1973
  (`member_congress_terms`).
- Who serves now, on the website, in the MCP tools, the open data and the
  iPhone app.

Every night `etl/memberTerms.ts` compares our table with the list, for the
Congress that sits and the one before it. `shared/memberService.js` turns a
member's rows into one of three answers: serving, left, or unknown. Unknown
makes no claim either way. It covers a row the list does not know, and the
first hours or days of a Congress, until the list says who was sworn in. Until
then the site offers only members already confirmed in the new Congress, and
says that it is still updating.

Caveat: The list is not an official record. In December 2026 we compared it
with Congress.gov for every member of the 119th Congress, and with the House
Clerk and the Senate for everybody who joined or left during it. Three first
days were wrong and are corrected in `etl/memberTerms.ts` (Edward Markey, Lisa
Murkowski, Ed Case). A few other days differ by one from the official record.
BallotWatch never says why somebody left.

## Derived Fields

BallotWatch stores the record as ingested. One field is added when a page is
made: a roll call's result, in the site's own words ("Motion agreed to"). The
server, the website, the MCP tools and the open data all take it from
`api/_lib/rollCallResult.js`; the iPhone app follows the same rule. The API and
MCP tools label this field `result_derived`.

The outcome is the chamber's own, because a count cannot say it. Passage and
amendments in the Senate sometimes need 60 votes by agreement, and the Vice
President can break a tie. The nightly import reads it from the vote lists of
Congress.gov (House) and the Senate
(`https://www.senate.gov/legislative/LIS/roll_call_lists/`) and stores the
chamber's word, such as "Agreed to", in `roll_calls.official_result`. The lists
cover the whole Congress, so a later correction arrives by itself. A tied
question that succeeded did so by the Vice President's vote; a ruling of the
chair is the exception, because it stands on a tie.

The election of the Speaker is counted instead: "Johnson (LA) elected" with more
than half of the votes cast for a person by name, otherwise "No one elected".
Congress.gov's list does not say who won. It has the text "Elected Speaker Name"
for all 20 elections since 2023, also for the 17 that elected nobody, and
BallotWatch never shows it.

Until the import has read a vote, its result is only what the count proves. In
the House that is a simple majority, or two-thirds for suspension of the rules
and veto overrides; a tie fails. In the Senate:

- More no than yes: it failed.
- A yes majority on a nomination, or on cloture for one: it succeeded.
- 60 yes or more, or two-thirds for a veto override, a treaty, a constitutional
  amendment or suspending a rule: it succeeded.
- A tie: "Tied", with a link to the official record.
- Any other yes majority under 60: no result, only the count.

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

Source: The official text of each bill, read by an OpenAI model, plus structured
bill and vote records. Nothing is written from a bill's title.

Used for:

- Plain-English bill explanations.
- Legislative-path narration.
- Voting-pattern narration.

Caveat: AI summaries are explanatory text. They do not replace source records.
