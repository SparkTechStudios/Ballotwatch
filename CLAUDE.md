# BallotWatch

Congressional voting tracker — React 18 + Vite SPA.

## Design System
Always read DESIGN.md before making any visual or UI decisions.
All font choices, colors, spacing, and aesthetic direction are defined there.
Do not deviate without explicit user approval.
In QA mode, flag any code that doesn't match DESIGN.md.

## Skill routing

When the user's request matches an available skill, ALWAYS invoke it using the Skill
tool as your FIRST action. Do NOT answer directly, do NOT use other tools first.
The skill has specialized workflows that produce better results than ad-hoc answers.

Key routing rules:
- Product ideas, "is this worth building", brainstorming → invoke office-hours
- Bugs, errors, "why is this broken", 500 errors → invoke investigate
- Ship, deploy, push, create PR → invoke ship
- QA, test the site, find bugs → invoke qa
- Code review, check my diff → invoke review
- Update docs after shipping → invoke document-release
- Weekly retro → invoke retro
- Design system, brand → invoke design-consultation
- Visual audit, design polish → invoke design-review
- Architecture review → invoke plan-eng-review

## Public API and agent surfaces

- `docs/api/openapi.yaml` is the OpenAPI source. `public/openapi.yaml` is a
  generated copy (`scripts/sync-openapi.mjs`, run on `prebuild`); never edit it
  by hand. `test/api/openapiParity.test.js` fails when they differ.
- `/politician/:id`, `/politician/:id/record`, `/bill/:congress/:type/:number`,
  and `/vote/:congress/:chamber/:session/:roll` are server-rendered by
  `api/prerender.js` through `vercel.json` rewrites. A new record route needs
  the React route, the rewrite, the sitemap (`api/sitemap.js`), and
  `public/llms.txt`.
- Pages that need a free account are listed once, in `GATED_PATHS` in
  `shared/access.js` (re-exported by `src/config/access.js`).
  `src/components/AccessGate.jsx` enforces it around every route and
  `api/sitemap.js` leaves those pages out. Keep record pages, the API and
  `/mcp` off the list: llms.txt, the MCP server and search results link to
  them. The members list (`/all`) is on it by the founder's decision
  (2026-11-17); do not take it off without asking. `/this-week` is public,
  is not in the visitors' row, and is shown on the landing (founder, 2026-11-17). `ProtectedRoute` and `RequireAuth` are legacy
  aliases; do not wrap new routes in them. The ZIP and address lookup (`/find-my-representative`) is public: a ZIP
  shows its people right away (founder, 2026-12-25, replacing the 2026-12-11
  account rule). `test/shared/access.test.js` and
  `test/components/AccessGate.test.jsx` cover the list.
- `GET /api/v1/*` and `/mcp` must keep working without a key. Limits live in
  `api/_lib/auth.js` and `api/_lib/rateLimit.js`.
- The browser never holds the Congress.gov or OpenFEC key. It calls
  `/api/proxy/congress/*` and `/api/proxy/fec/*` (`api/proxy/`,
  `api/_lib/upstreamProxy.js`), which allow-list the upstream paths and
  parameters the app uses and rate limit per IP (`api/_lib/proxyRoute.js`).
  A new upstream call needs an allow-list entry. Never give these keys a
  `VITE_` prefix.
- All readers together have one allowance an hour at the FEC, and a member's page
  asks it about six times. So its answers count for six hours at the edge
  (`cacheControl` in `api/_lib/upstreamProxy.js`). Never check many members
  through the live site: on December 28, 2026 that left pages without campaign
  money for up to half an hour. The FEC's lists of candidates and totals are files to
  download, and `test/services/donations.test.js` has the difficult cases.
- The House elects its Speaker by name. Such a vote is stored as position
  `Candidate` with the name in `votes.candidate`. `shared/namedBallot.js` is the
  only place that decides what a named ballot is, counts it and says who was
  elected. Never read a winner from `roll_calls.official_result` or show it: it
  is the text "Elected Speaker Name" on every such vote, also when nobody won.
  It is a vote cast, and no part of yea, nay or party loyalty. Such a
  ballot is only ever written whole, in one statement: pages count the winner
  from its rows, so half a ballot names the wrong one. An answer we do not know
  is never "Not Voting": the position is null, or the roll call is not stored.
- `PLACEHOLDER_TITLE_RE` in `api/_lib/indexGate.js` and `etl/utils.ts` must
  stay identical: the index gate, the sitemap, the ETL loader, and
  `etl/repairPlaceholderTitles.ts` all decide "stub or real title" with it.
  `test/etl/billTitlePreservation.test.ts` asserts parity.

## Counting visits

- The main number is `lookup_returned`: people who come back in a later week to
  look up who represents them (the founder's goal for BallotWatch). People are
  counted by `real_visit`, never by page views: most page views are automated
  (13,099 in the 30 days to December 25, 2026, of which 176 came from a link or
  a search). `npm run traffic` prints both.
- Page views and `real_visit` come from `src/components/Measurement.jsx`. Every
  other event goes through `measure()` in `src/utils/measure.js`, with its name
  written out. Name each event and field on the privacy page. Never send an
  address, a ZIP code, a person's name or typed text. Page addresses go out
  without their query string, except `ref` and the `utm_` labels
  (`trimAddress`), and `<meta name="referrer">` in `index.html` keeps the
  address out of request headers.
- A page that sends some readers on (sign-in, an account page) counts only for
  readers who stay: `staysHere` in `Measurement.jsx`. A lookup counts when its
  answer is on the screen, once, in every form that finds a reader's members
  (`countLookup`). Weeks start on Monday, UTC, in the site and in the report.
- A route with a parameter needs its pattern, and what the parameter looks like,
  in `src/utils/pageKind.js`. Tests compare both with `src/App.jsx`.
- One event per action, sent when it is finished. Do not add an event for
  something a page view already shows.
- Never remove, gate or rename an event, or `<Measurement />`, unless the founder
  asked to stop counting that.

## Navigation

- There are two navigations, and they never share a list. A visitor has the
  website's row (`NAV_LINKS` in `src/components/Navigation.jsx`; the server draws
  the same row in `chrome`, `api/_lib/renderPage.js`). A signed-in reader has the
  platform's menu on every page but sign-in
  (`src/config/platform.js`, `src/components/PlatformNav.jsx`). On October 6, 2026
  the two were one: the founder asked for a quieter landing page, and every
  signed-in reader lost the way to members, bills, the map and the rest until
  December 27.
- The platform is a portal of its own (founder, December 27, 2026: "I shouldn't see
  the nav anymore ... That shouldn't happen on any platform either"). No bar across
  the top and no website footer. The profile picture at the top right opens the
  account (`src/components/AccountSheet.jsx`): every account option goes there, and
  below them stands what only the footer has (`PLATFORM_ABOUT`). A new link in the
  footer needs its entry in the menu or in that list.
- The landing page is for people who are not signed in: whoever is and opens `/` is
  on My reps (`src/components/Home.jsx`), with the rest of the address, because a
  campaign can be in it. Opening the site is not a lookup, also with Back or a
  reload: My reps then takes the seat that the last one found, sends the address
  nowhere and counts nothing. Only when none is kept for this address and this
  Congress does it look the address up, and count that. What
  a reader can do on the landing page needs a place on the platform too: the lookup
  by ZIP code, the invitation to the study and the letter to a senator have theirs
  from My reps.
- Everything fits: each entry of the row, the menu, the rail and the tabs is whole
  and on one line from 320 to 1440 pixels, also on a phone on its side, nothing of a
  page lies under the profile picture, the rail or the tabs, and nothing of the open
  menu under the picture or the close button, however far it is scrolled
  (`doesNotFit` in `test/e2e/platform.spec.ts`).
- Every page has a way in. `test/components/Platform.reach.test.jsx` compares the
  routes in `src/App.jsx` with the menu, the row, the footer and the account. A new page needs
  an entry in the menu, or a link from another page that the test names. A page
  that needs an account has to be in the menu itself.
- `test/components/Platform.visit.test.jsx` clicks through the real app by what is
  on the screen (`test/helpers/window.js`), and `test/e2e/platform.spec.ts` does it in
  a real Chrome on GitHub. A new menu entry needs its page's title in
  `test/helpers/platformTitles.js`.
- An entry leaves the menu, the row or the footer only in the founder's own words.
  Never change the test's lists to make a change pass.
- Nothing of an account shows to a visitor or while signing in: ask
  `usePlatform()`, nothing else. What the browser saves for a reader belongs to the
  account (`owner` in `src/services/userService.js`). When an account ends, every open
  page starts anew (`src/utils/useReaderTurn.js`), so a page needs no rule of its own.
- Whoever signs in on the landing page goes on to the platform, never back to the
  landing page (`src/utils/safeNextPath.js`). From any other page a reader comes back
  to that page.
- The server's copy of a page is never hidden, but for one: somebody with a stored
  session does not see the landing page, because they go on from it, and after four
  seconds it is there for them too. `data-session` and `data-app` (`index.html`) only
  decide how a page looks until the app is there, and both go after four seconds
  (`test/components/firstPaint.test.js`), but not on the blog, where it would move the text.
- After a change to a page, look at it as a signed-in reader too, at 390 and 1440
  pixels, and get there through the menu. A redesign starts with the list of what
  can be reached today.

## Developer features

- Anything for developers (the API, open data, llms.txt) is explained on
  `/developers`, linked as "For developers" in the nav and footer. Never give it
  a section on the landing page.
- The MCP server is for every reader who has an assistant: `/ask-your-ai` explains
  it, the nav, the menu and the footer link it, and the landing shows one real
  question with its answer (founder, 2026-12-27: "Why are we not emphasizing the
  MCP features?", which replaces the 2026-11-17 rule for this feature). The
  answers in `src/data/askYourAi.js` are Claude's own, word for word, with the day
  they were given. Never edit or invent one: ask again through the live server,
  check every number against the official record, and change the date.
- There is no "For offices" page and the site does not mention the office
  channel (founder, 2026-11-17). The backend for it stays; do not surface it
  without being asked.
