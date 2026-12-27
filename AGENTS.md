# BallotWatch

Congressional voting tracker — React 18 + Vite SPA.

The vote-forecast code is currently a fail-closed data foundation only. Do not
add model training, prediction APIs, market recommendations, or public forecast
UI until `docs/methodology/forecast-data-provenance.md` reports `GO`.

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

## Navigation

- There are two navigations, and they never share a list. A visitor has the
  website's row (`NAV_LINKS` in `src/components/Navigation.jsx`; the server draws
  the same row in `chrome`, `api/_lib/renderPage.js`). A signed-in reader has the
  platform's menu on every page but the landing and sign-in
  (`src/config/platform.js`, `src/components/PlatformNav.jsx`). On October 6, 2026
  the two were one: the founder asked for a quieter landing page, and every
  signed-in reader lost the way to members, bills, the map and the rest until
  December 27.
- Every page has a way in. `test/components/Platform.reach.test.jsx` compares the
  routes in `src/App.jsx` with the menu, the row and the footer. A new page needs
  an entry in the menu, or a link from another page that the test names. A page
  that needs an account has to be in the menu itself.
- `test/components/Platform.visit.test.jsx` clicks through the real app by what is
  on the screen (`test/helpers/window.js`), and `test/e2e/platform.spec.ts` does it in
  a real Chrome on GitHub. A new menu entry needs its page's title in
  `test/helpers/platformTitles.js`.
- An entry leaves the menu, the row or the footer only in the founder's own words.
  Never change the test's lists to make a change pass.
- Nothing of an account shows on the landing page or while signing in: ask
  `usePlatform()`, nothing else. What the browser saves for a reader belongs to the
  account (`owner` in `src/services/userService.js`). When an account ends, every open
  page starts anew (`src/utils/useReaderTurn.js`), so a page needs no rule of its own.
- Whoever signs in on the landing page goes on to the platform, never back to the
  landing page (`src/utils/safeNextPath.js`). From any other page a reader comes back
  to that page.
- The server's copy of a page is never hidden. `data-session` and `data-app`
  (`index.html`) only decide how it looks until the app is there, and both go after
  four seconds (`test/components/firstPaint.test.js`).
- After a change to a page, look at it as a signed-in reader too, at 390 and 1440
  pixels, and get there through the menu. A redesign starts with the list of what
  can be reached today.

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
  `api/sitemap.js` leaves those pages out. Keep record pages, `/this-week`,
  the API and `/mcp` off the list: llms.txt, the MCP server and search
  results link to them. `ProtectedRoute` and `RequireAuth` are legacy
  aliases; do not wrap new routes in them. `test/shared/access.test.js` and
  `test/components/AccessGate.test.jsx` cover the list.
- `GET /api/v1/*` and `/mcp` must keep working without a key. Limits live in
  `api/_lib/auth.js` and `api/_lib/rateLimit.js`.
- The browser never holds the Congress.gov or OpenFEC key. It calls
  `/api/proxy/congress/*` and `/api/proxy/fec/*` (`api/proxy/`,
  `api/_lib/upstreamProxy.js`), which allow-list the upstream paths and
  parameters the app uses and rate limit per IP (`api/_lib/proxyRoute.js`).
  A new upstream call needs an allow-list entry. Never give these keys a
  `VITE_` prefix.
- `PLACEHOLDER_TITLE_RE` in `api/_lib/indexGate.js` and `etl/utils.ts` must
  stay identical: the index gate, the sitemap, the ETL loader, and
  `etl/repairPlaceholderTitles.ts` all decide "stub or real title" with it.
  `test/etl/billTitlePreservation.test.ts` asserts parity.
