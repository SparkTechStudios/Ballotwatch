# BallotWatch for iOS

A native SwiftUI app built from the same design system and data as the web app.
It reads the same Supabase tables the React SPA reads, so both clients show the
same numbers.

## Running it

This repo is public, so no API key is committed. Generate your local config
from the repo-root `.env` first:

```bash
ios/scripts/make-secrets.sh   # writes ios/BallotWatch/Secrets.plist (gitignored)
```

`SUPABASE_URL` and `SUPABASE_ANON_KEY` are the only values. Congress.gov and
OpenFEC are reached through the site's proxy (`https://www.ballotwatch.io/api/proxy/*`,
`api/_lib/upstreamProxy.js`), so their keys never ship in the app. A new
upstream call needs an allow-list entry there. See
`BallotWatch/Secrets.example.plist`.

The Xcode project is generated, not checked in as a hand-edited file. After
cloning or after adding/removing source files:

```bash
cd ios
xcodegen generate          # brew install xcodegen
open BallotWatch.xcodeproj
```

Then build and run against any iOS 17+ simulator or device.
`project.yml` signs with the BallotWatch team (`772YSVJ4U7`) and the bundle ID
`io.ballotwatch.app` (`com.ballotwatch.app` belongs to another team). To build
for a device under your own account, change the team under **Signing &
Capabilities**; automatic signing remains enabled.

From the command line:

```bash
xcodebuild -project BallotWatch.xcodeproj -scheme BallotWatch \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 16 Pro' build

xcodebuild test -project BallotWatch.xcodeproj -scheme BallotWatch \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 16 Pro'

# Physical device (replace the placeholders with your values)
xcodebuild -project BallotWatch.xcodeproj -scheme BallotWatch \
  -destination 'platform=iOS,id=<device-udid>' \
  DEVELOPMENT_TEAM=<team-id> -allowProvisioningUpdates build
```

## TestFlight

Bump `CFBundleVersion` in `BallotWatch/Info.plist`, then, from a logged-in
Terminal on the Mac:

```bash
ios/scripts/testflight.sh
```

It archives a Release build and uploads it using `ExportOptions.plist`
(`app-store-connect`, `destination: upload`, automatic signing). Before the
first upload it needs three things: Xcode signed in to an Apple ID on team
`772YSVJ4U7` with the Admin or App Manager role, the App Store Connect app
record for `io.ballotwatch.app` (create it in App Store Connect > Apps > +; the
CLI tools can't), and a click on **Always Allow** if macOS asks for keychain
access to the signing key.

## Xcode Cloud

The project file is generated, so Xcode Cloud cannot find it on its own.
`ci_scripts/ci_post_clone.sh` runs after the clone: it installs XcodeGen and
generates `BallotWatch.xcodeproj` (with the shared `BallotWatch` scheme from
`project.yml`). To archive or distribute from Xcode Cloud, add `SUPABASE_URL`
and `SUPABASE_ANON_KEY` under the workflow's Environment Variables; the script
writes `Secrets.plist` from them and refuses to archive without them.

## What's in it

| Tab | What it does |
|---|---|
| **My Reps** | Opens on one question under the sky, "Who Speaks For You?". A ZIP names your two senators, your House member where the state has one seat, and the delegate of a territory or the District of Columbia; a street address or your location names the exact district (Census geocoder). Then it is the people who represent you, and the members you follow. |
| **Floor** | The latest recorded votes of the House and the Senate, day by day, with sanity-checked tallies and the official result, then what the House has scheduled. Opens the vote with every member's answer, or the bill. |
| **Bills** | Search and browse 180,000+ bills, narrowed by Congress and kind. A bill page carries the plain-English explanation, the official CRS summary, where the bill stands, its votes with the party split, committees, cosponsors and the sponsor. |
| **Members** | Everyone in Congress, by chamber, leadership, party and state, searchable by name. A member's page has three figures (votes with their party, attendance, votes this Congress), every vote with their Yes or No, close votes, where they stand, and campaign money. |

The person at the top right of every tab opens the account sheet: sign in, light
or dark, what you follow, the glossary, the methodology and the site's own pages.

Bills can be watched and members followed without an account — those live in
`UserDefaults`. Signing in (Supabase email auth, tokens in the Keychain) is
optional and only exists to sync them.

## Architecture

No third-party packages. `PostgREST.swift` is a small hand-rolled client
covering the query surface this app uses, which keeps the build dependency-free.

```
BallotWatch/
  Design/       Theme, Typography, Sky, Controls, People, Votes, Page  ← DESIGN.md, "iPhone App"
  Models/       Codable models + BillKey/RollCallMeta parsers
  Services/     PostgREST, BallotWatchAPI, FloorVotes, VotingPatterns,
                CongressAPI, DistrictLookup, AuthStore, UserData
  Features/     MyRep, Feed, Bills, Members, More
  Resources/    Fonts, sky.webp, Assets.xcassets
```

### Where the data comes from

- **Supabase (PostgREST)** — `politicians`, `bills`, `votes`, `roll_calls`,
  `roll_call_stats`, `member_stats`, `bill_explanations`,
  `bill_committee_routings`, `etl_metadata`. Read with the public anon key; all
  read policies are "viewable by everyone" because congressional voting records
  are public record.
- **Congress.gov** (via the site proxy) — district numbers for House members.
  The Supabase roster stores `district` as `NULL` for every House member, so
  "who holds CA-12" has to come from here. The Bills tab also browses the
  current Congress from Congress.gov's live bill list. If that list fails, or
  its first page takes more than 5 seconds (`BillsCongressGov.listTimeout`;
  the other `BillsCongressGov` requests wait 20), the tab shows the database
  copy instead. A bill page shows the database copy as soon as it is there
  (`BillDetailModel.congressGovBudget` is zero), and fills in Congress.gov's
  timeline, cosponsors, committees and text as they arrive. Who acts next is
  said only once every step is in. A visit cut short
  (the sponsor opened over the page) keeps what arrived, and the next one asks
  only for the rest. Both follow the Congress in session
  (`FloorWeb.currentCongress`), the 120th from noon in Washington on 2027-01-03.
- **OpenFEC** (via the site proxy) — campaign-finance totals and receipts.
- **US Census Geocoder** — address and coordinate → congressional district.
  (Google's Civic Information Representatives endpoint shut down 2025-04-30.)
- **Supabase Edge Functions** — `explain-bill`, so the OpenAI key stays
  server-side and the generated text is cached for every user.

### Design system

The app is the website's "Big Sky" design made native; see "iPhone App" in
`DESIGN.md`. `Theme.swift` and `Typography.swift` are its tokens and type scale:
if one changes there, change it here too. Hanken Grotesk is embedded in four fixed
weights (`Resources/Fonts`), because UIKit takes the height of a line from the font
file: the headline face sits on 1.0 em, the medium and semibold faces on 1.2 em.
`sky.webp` is the site's `public/sky/capitol-phone.webp`.

`Sky.swift` has the two pages that stand on the sky, `SkyHero` and `SkyPage`.
`SkyClock.swift` makes the clock white there: SwiftUI has no way to say so, so a
clear window that takes no touches answers for it.

## Domain rules worth knowing

These are ported from the web services rather than reinvented, and are covered
by unit tests in `BallotWatchTests/DomainTests.swift`:

- **A tally is shown only if it's plausible.** Yea + Nay must be greater than
  zero and no larger than the chamber (441 / 100: six delegates vote on
  amendments with the 435 members of the House). Some ingested
  `roll_call_stats` rows double-count party columns; those are suppressed. The
  page of one vote counts the members' own votes. The stored row stands in when
  it has more of them and still fits into the chamber beside those who were
  present or absent.
- **Results are the official ones.** `roll_calls.official_result` holds how each
  vote ended, in the words of the House Clerk and the Senate; the nightly import
  fills it. A Senate vote without it says only what its count proves, and a tie
  says "Tied". A House vote without it uses the real thresholds: two-thirds to
  suspend the rules or override a veto, otherwise a simple majority.
- **Where a bill stands** comes from the codes the Library of Congress gives its
  steps: 8000 the House passed it, 17000 the Senate did. A text named "Enrolled
  Bill" means that both passed the same words. The texts of the steps say it in
  too many ways, and "Rule H. Res. 988 passed House." is not about the bill.
- **Placeholder bill titles are hidden.** Titles that merely repeat the bill
  number show as the number alone.
- **Independence** counts only Yea/Nay votes where a party breakdown exists.
  Caucusing independents are measured against their caucus (see
  `VotingPatterns.caucusOverrides`, which must stay in sync with
  `src/data/caucusOverrides.js`, `etl/computeStats.ts`, and
  `etl/recomputeRollCallStats.ts`).
- **Seat successions** keep a departing member's votes attributed to them. The
  Senate vote ETL separates a successor from a predecessor who shares their
  surname using first name plus term dates (`resolveSenator` in
  `etl/extractHouseVotes.ts`); resolving by surname alone silently moved 823
  votes onto the wrong senator.

## Tests

246 unit tests over the domain logic and how the Bills tab and bill pages load,
and 13 UI smoke tests that run against the live backend — the most likely
failure in this app is a query shape drifting from the schema, and a mocked
test would never catch that. UI tests assert on structure, not on specific
names or counts, so they don't fail whenever Congress votes.

UI tests launch the app with `--reset-state` so a saved location from a previous
run doesn't leak into the next.

## Known gaps

- District partisan-lean analysis exists on the web but not here — it depends
  on data files that aren't in Supabase, and approximating it on a
  transparency tool would be worse than omitting it.
- The web app's AI Congress simulation, developer portal, and historical chamber
  are not ported.
