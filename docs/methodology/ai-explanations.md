# AI Explanations

BallotWatch uses AI to make dense legislative records easier to read. AI is not
used as a source of factual truth.

## Inputs

A bill's explanation is written from its official text on Congress.gov
(`shared/billExplainer.js`). While no text is published, AI reads the official
summary by the Congressional Research Service instead. With neither there is no
explanation: nothing is written from a title.

Other AI functions receive structured data such as:

- Current bill stage.
- Committee routing.
- Roll call question text.
- Deterministic statistics computed by BallotWatch.

## Guardrails

- AI output cannot invent vote counts or percentages.
- Generated explanations are cached with a prompt version.
- Some flows use forbidden-word filters to avoid politically loaded phrasing.
- If generation fails, the app should fall back to deterministic copy.
- The API, share cards, server-rendered bill pages, and the MCP `explain_bill`
  tool only ever read a cached explanation; nothing is generated on demand for them. A
  cached explanation is used only when it was generated for the bill as it is
  titled now (`explanationMatchesBill` in `api/_lib/indexGate.js`).

## Display Standard

AI text should be signaled typographically as editorial marginalia or section-level
disclosure. Do not add per-sentence AI badges.

Where there is room for one sentence, it is the official CRS summary where there
is one, otherwise the first sentence of an explanation written from the bill's
own text, otherwise nothing (`api/_lib/billSummary.js`). That is the `summary` in
the API, in link previews, on share images and in search results. In the API
`summary_source` is `crs` for the official summary; every value that starts with
`ai-` was written by AI. Everywhere else the text itself says so.

## Caveats

AI explanations can simplify or omit nuance. Users should be able to open the
source record or methodology page from any AI-assisted section.

## Code References

- `shared/billExplainer.js`
- `api/_lib/billSummary.js`
- `supabase/functions/explain-bill/index.ts`
- `supabase/functions/explain-state-bill/index.ts`
- `supabase/functions/explain-bill-path/index.ts`
- `supabase/functions/narrate-votes/index.ts`
- `src/services/votingPatternNarration.js`
- `api/_lib/indexGate.js`
- `api/_lib/mcpTools.js`
