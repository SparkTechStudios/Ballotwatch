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
| **My Rep** | ZIP or street address → your House member and two senators. Address goes through the Census geocoder for an exact district; a bare ZIP resolves to a state and shows the whole delegation, because ZIPs cross district lines. "Use my location" does the same lookup by coordinate. |
| **Floor** | Every recorded roll call, newest first, with sanity-checked tallies and results. Drills into the bill, or into a member-by-member breakdown. |
| **Bills** | Search and browse 180,000+ bills. Server-side search with debounce and pagination. Bill detail carries the official CRS summary, the cached AI explanation, roll-call results with party splits, committee routing, and the sponsor. |
| **Members** | The full roster, filterable by chamber and party, searchable by name or state. Member detail is an article: vote record, independence score, policy breakdown, notable votes, sponsored bills, full voting history. |
| **More** | Account, watched bills, followed members, data provenance, and the methodology page. |

Bills can be watched and members followed without an account — those live in
`UserDefaults`. Signing in (Supabase email auth, tokens in the Keychain) is
optional and only exists to sync them.

## Architecture

No third-party packages. `PostgREST.swift` is a small hand-rolled client
covering the query surface this app uses, which keeps the build dependency-free.

```
BallotWatch/
  Design/       Theme.swift, Typography.swift, Components.swift  ← DESIGN.md, ported
  Models/       Codable models + BillKey/RollCallMeta parsers
  Services/     PostgREST, BallotWatchAPI, FloorVotes, VotingPatterns,
                CongressAPI, DistrictLookup, AuthStore, UserData
  Features/     MyRep, Feed, Bills, Members, More
  Resources/    Fonts, Assets.xcassets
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
  copy instead. A bill page shows the database copy once Congress.gov has had
  4 seconds (`BillDetailModel.congressGovBudget`), and fills in Congress.gov's
  timeline, cosponsors, committees and text as they arrive. A visit cut short
  (the sponsor opened over the page) keeps what arrived, and the next one asks
  only for the rest. Both follow the Congress in session
  (`FloorWeb.currentCongress`), the 120th from 2027-01-03.
- **OpenFEC** (via the site proxy) — campaign-finance totals and receipts.
- **US Census Geocoder** — address and coordinate → congressional district.
  (Google's Civic Information Representatives endpoint shut down 2025-04-30.)
- **Supabase Edge Functions** — `explain-bill`, so the OpenAI key stays
  server-side and the generated text is cached for every user.

### Design system

`Design/Theme.swift` and `Design/Typography.swift` are a direct port of
`DESIGN.md`. Inter for everything readable (Inter Display 600 for headlines,
no serif, no italic accents) and Geist Mono for anything numeric — both
embedded as app resources rather than loaded from a CDN. Warm paper (`#FAFAF7`) and warm near-black (`#111110`) in
dark mode; one accent (`#1D4ED8`) used sparingly. Party colors appear only as
small text tags and thin indicator bars, never as card backgrounds.

If a token changes in `DESIGN.md`, change it in `Theme.swift` too.

## Domain rules worth knowing

These are ported from the web services rather than reinvented, and are covered
by unit tests in `BallotWatchTests/DomainTests.swift`:

- **A tally is shown only if it's plausible.** Yea + Nay must be greater than
  zero and no larger than the chamber (435 / 100). Some ingested
  `roll_call_stats` rows double-count party columns; those are suppressed. Where
  the batch job lags, counts are recomputed from individual votes instead.
- **Senate results are the official ones.** `SenateResults.generated.swift`
  holds how each roll call ended, from the Senate's own lists; the website's
  script writes it (`npm run data:senate-results`). A vote newer than the lists
  says only what its count proves, and a tie says "Tied".
- **House results use real thresholds.** Suspension of the rules needs
  two-thirds, everything else a simple majority, and a tie fails.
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

73 unit tests over the domain logic and how the Bills tab and bill pages load,
and 7 UI smoke tests that run against the live backend — the most likely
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
