export const FEATURE_READABILITY = [
  {
    feature: 'Representative lookup',
    question: 'Who represents this address or district?',
    source: 'Census district data and congressional member records',
    cadence: 'Updated as source data and member terms change',
    action: 'Find representatives and open their voting records',
  },
  {
    feature: 'Bill tracker',
    question: 'What does this bill do and where is it now?',
    source: 'Congress.gov bill, action, sponsor, and committee data',
    cadence: 'Updated by the ETL pipeline',
    action: 'Search bills, inspect source links, and share citations',
  },
  {
    feature: 'Vote records',
    question: 'How did a member vote?',
    source: 'House and Senate roll call records',
    cadence: 'Updated as new roll calls publish',
    action: 'Filter by member, date, bill, chamber, or issue',
  },
  {
    feature: 'Legislative path',
    question: 'Where does this bill go next?',
    source: 'Committee routing plus BallotWatch methodology',
    cadence: 'Recomputed when bill routing changes',
    action: 'Read the route, caveat, and methodology version',
  },
  {
    feature: 'Campaign finance context',
    question: 'What money context is visible?',
    source: 'Federal Election Commission data and local industry mapping',
    cadence: 'Refreshed as campaign finance data is queried',
    action: 'Inspect donors, industries, and visible caveats',
  },
  {
    feature: 'API and open data',
    question: 'How can I build with BallotWatch?',
    source: 'Daily CC0 bulk files, the keyless API, the OpenAPI spec, and the MCP server',
    cadence: 'Bulk files rebuilt daily; the API reads live data',
    action: 'Download the full record, call the API, or point an agent at /mcp',
  },
]

export const OPEN_TRACKS = [
  {
    title: 'Use the app',
    text: 'Find representatives, browse bills, check votes, and read source-linked summaries without needing to understand congressional databases first.',
    links: [
      { label: 'Find representatives', to: '/my-representative' },
      { label: 'Browse bills', to: '/bills' },
    ],
  },
  {
    title: 'Use the data',
    text: 'Download every member, bill, roll call and vote as daily CSV or NDJSON files (CC0, public domain), or query the keyless API and MCP server.',
    links: [
      { label: 'Download the full record', href: '/open#download' },
      { label: 'API docs', to: '/developers/docs' },
    ],
  },
  {
    title: 'Check the work',
    text: 'Every computed or AI-assisted feature should explain its source, method, update cadence, caveat, and code reference.',
    links: [
      { label: 'Methodology', to: '/methodology' },
      { label: 'Data sources', to: '/data-sources' },
    ],
  },
  {
    title: 'Contribute',
    text: 'Improve docs, examples, tests, accessibility, data QA, and methodology. Corrections need public source evidence.',
    links: [
      { label: 'GitHub', href: 'https://github.com/Shoberman2/politalapp' },
      { label: 'Starter issues', href: 'https://github.com/Shoberman2/politalapp/blob/main/docs/starter-issues.md' },
    ],
  },
]

export const METHODOLOGY_PAGES = [
  {
    slug: 'data-sources',
    title: 'Data sources',
    dek: 'Where BallotWatch data comes from and what each source supports.',
    source: 'Congress.gov, govinfo.gov, the House Clerk, the U.S. Senate, docs.house.gov, congress-legislators, the Census Bureau, the FEC, and BallotWatch ETL metadata',
    related: { to: '/data-sources', label: 'Every source, and how often we read it' },
    cadence: 'Reviewed as source integrations change',
    caveat: 'Official records can be corrected after first publication, and source coverage varies by dataset.',
    codeRefs: ['etl/README.md', 'etl/run.ts', 'etl/billFacts.ts', 'supabase/schema.sql'],
    sections: [
      {
        heading: 'Federal legislation and votes',
        body: 'Congress.gov and chamber roll call feeds support bills, actions, and vote positions.',
      },
      {
        heading: 'Sponsors, cosponsors and committees',
        body: 'For bills since January 2025 these come from the bill status files Congress publishes every day on govinfo.gov, with the policy area and the day of introduction. Each night we compare every bill of the current Congress with them. The title and the stage, and the bills of the last day, come straight from Congress.gov.',
      },
      {
        heading: 'When members serve',
        body: 'The first and last day of each member’s service come from congress-legislators, a public-domain list kept by volunteers. In the first days of a new Congress it can take a while to say who was sworn in.',
      },
      {
        heading: 'District lookup',
        body: 'Census district data supports address-to-district matching. Redistricting, vacancies, and special elections can create temporary ambiguity.',
      },
      {
        heading: 'Campaign finance',
        body: 'FEC records provide donation and committee context. Finance records add context; they do not prove causation.',
      },
    ],
  },
  {
    slug: 'ai-explanations',
    title: 'Source-linked explanations',
    dek: 'How BallotWatch explains congressional records with structured public data and AI assistance.',
    source: 'The bill’s official text from Congress.gov, and structured vote, routing, and statistics records passed to server-side AI functions',
    cadence: 'Cached by prompt version and regenerated when prompts change',
    caveat: 'AI text is explanatory. It does not replace official source records.',
    codeRefs: [
      'shared/billExplainer.js',
      'supabase/functions/explain-bill-path/index.ts',
      'supabase/functions/narrate-votes/index.ts',
    ],
    sections: [
      {
        heading: 'Grounded inputs',
        body: 'A bill’s explanation is written from its official text, or from the official summary while no text is published. Nothing is guessed from a title. Other AI functions receive structured records such as committee routing, roll call question text, and computed statistics.',
      },
      {
        heading: 'Guardrails',
        body: 'AI output cannot invent vote counts or percentages. Some flows filter politically loaded phrasing and fall back to deterministic copy when needed.',
      },
      {
        heading: 'Display standard',
        body: 'Generated explanations use section-level disclosure and editorial marginalia, not per-sentence badges. In the API, summary_source says whether a bill’s summary is the official one or was written by AI.',
      },
    ],
  },
  {
    slug: 'committee-survival',
    title: 'Committee survival',
    dek: 'How often bills assigned to a primary committee advance beyond that committee.',
    source: 'Bill committee routing, legislative stages, and BallotWatch committee survival computation',
    cadence: 'Recomputed when routing backfills or weekly jobs run',
    caveat: 'This is descriptive history, not a prediction.',
    codeRefs: ['etl/computeCommitteeSurvival.ts', 'src/components/BillRoutingPanel.jsx'],
    sections: [
      {
        heading: 'Primary committee',
        body: 'Each bill counts toward exactly one primary committee: the earliest referral, with ties broken by committee code.',
      },
      {
        heading: 'Advanced bills',
        body: 'A bill counts as advanced when routing or legislative-stage data shows reported, discharged, markup activity, floor consideration, or later progress.',
      },
      {
        heading: 'Confidence floor',
        body: 'Percentages should only display when enough committee history exists to avoid noisy numbers.',
      },
    ],
  },
  {
    slug: 'sponsor-activity',
    title: 'Sponsor activity',
    dek: 'What primary bill sponsorship can and cannot tell you about a member.',
    source: 'The bill status files Congress publishes on govinfo.gov',
    cadence: 'Updated every night',
    caveat: 'Bill count is activity, not effectiveness.',
    codeRefs: ['src/components/SponsorActivityBadge.jsx', 'etl/billFacts.ts'],
    sections: [
      {
        heading: 'Primary sponsorship only',
        body: 'The count includes bills where the member is the primary sponsor. Cosponsorship is separate behavior.',
      },
      {
        heading: 'Median comparison',
        body: 'Chamber medians help readers understand scale, but new members and replacements need careful denominator handling.',
      },
      {
        heading: 'Interpretation',
        body: 'A single major bill and many symbolic resolutions can look similar in simple counts. The UI should say that plainly.',
      },
    ],
  },
  {
    slug: 'campaign-finance-matching',
    title: 'Campaign finance matching',
    dek: 'How donation context is matched to member profiles and policy areas.',
    source: 'Federal Election Commission data and BallotWatch industry mapping',
    cadence: 'Refreshed when finance data is queried or mappings change',
    caveat: 'Campaign finance context does not prove why a member voted a certain way.',
    codeRefs: ['src/services/donations.js', 'src/data/industryMap.js'],
    sections: [
      {
        heading: 'Candidate matching',
        body: 'BallotWatch matches names and states to FEC candidate records. It takes the newest race for the seat that a member holds. When a member of the House has run for the Senate too, under the same name, it takes the newer race, and of two in one election cycle the one that has raised more. A race without a report counts only when there is no other. Then it aggregates available donation records.',
      },
      {
        heading: 'Industry mapping',
        body: 'Local mapping connects industries to policy areas so readers can compare context against voting behavior.',
      },
      {
        heading: 'Caveat',
        body: 'The feature provides context only. It should never imply causation without evidence.',
      },
    ],
  },
  {
    slug: 'corrections',
    title: 'Corrections',
    dek: 'How source-linked data corrections should work.',
    source: 'Public source URLs submitted by users and reviewed by maintainers',
    cadence: 'Reviewed as reports arrive',
    caveat: 'Corrections are for factual records and methodology, not political agreement.',
    codeRefs: ['.github/ISSUE_TEMPLATE/data_correction.yml', 'CONTRIBUTING.md'],
    sections: [
      {
        heading: 'Required evidence',
        body: 'A correction needs a BallotWatch record, the field that appears wrong, the expected value, and a public source URL.',
      },
      {
        heading: 'Review',
        body: 'Maintainers review corrections, update code or data where appropriate, and record material accepted corrections publicly.',
      },
      {
        heading: 'Not a correction',
        body: 'Campaign messaging, partisan framing, or claims without public sources should be closed rather than merged into the data layer.',
      },
    ],
  },
]
