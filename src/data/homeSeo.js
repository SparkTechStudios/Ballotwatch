// Homepage SEO and structured data, shared by the React landing (through
// src/components/SEO.jsx) and the server-rendered homepage (api/prerender.js
// kind=home), so what crawlers and AI answer engines read on `/` matches what
// visitors see. Plain JS with no React or Vite imports: the Node function
// imports this file directly.

import { BRAND } from '../config/brand.js'
import { FEATURED_VOTE } from './featuredVote.js'
import { LANDING_FAQ } from './landingFaq.js'
import { DATA_LICENSE, OPEN_DATA_TABLES, MANIFEST_URL, DATAPACKAGE_URL, openDataFiles, currentCongress } from '../../shared/openData.js'

export const SITE_URL = 'https://www.ballotwatch.io'
export const GITHUB_URL = 'https://github.com/Shoberman2/politalapp'
export const DEFAULT_OG_IMAGE = `${SITE_URL}/congress.jpg`

export const HOME_TITLE = 'Who’s in Congress? Members and Recent Votes | BallotWatch'
export const HOME_DESCRIPTION = 'Find your senators and House representative. Check each member’s congressional voting record and see what the House and Senate just voted on.'
export const HOME_H1 = 'Congress, In Plain English.'
export const HOME_MISSION = 'See how your senators and House member voted.'
export const HOME_ABOUT = `${BRAND.name} is a free, open-source, nonpartisan record of the U.S. Congress. Anyone can find their representatives, read individual bills and voting records, check the official source and write to a representative about a vote. Records come from Congress.gov, the House Clerk and the Senate.`

// What the home page shows, in its order, for readers without JavaScript.
export const HOME_FEATURES = [
  { id: 'votes', title: 'See How They Voted', body: 'Every recorded vote in the House and Senate, member by member.', href: '/this-week', label: 'Recent votes' },
  { id: 'record', title: 'Know Their Record', body: 'See what each member voted on and when they didn’t vote.', href: '/members', label: 'All members of Congress' },
  { id: 'ask', title: 'Ask Your Own AI', body: 'Connect Claude or ChatGPT to our free MCP server and ask about Congress in your own words.', href: '/ask-your-ai', label: 'Connect your AI' },
  { id: 'write', title: 'Tell Them What You Think', body: 'BallotWatch starts the message. You make it yours and send it on the member’s official page.', href: `${FEATURED_VOTE.path}#tell-your-rep`, label: 'Write about a vote' },
]

export const HOME_LINKS = [
  { href: '/members', label: 'Members of Congress' },
  { href: '/incoming-congress', label: 'Who’s joining and leaving Congress' },
  { href: '/bills', label: 'Bills' },
  { href: '/ask-your-ai', label: 'Ask your AI' },
  { href: '/how-it-works', label: 'How it works' },
  { href: '/government', label: 'How the government works' },
  { href: '/glossary', label: 'Glossary' },
  { href: '/blog', label: 'Blog' },
  { href: '/methodology', label: 'Methodology' },
  { href: '/data-sources', label: 'Data sources' },
  { href: '/about', label: 'About' },
  { href: '/developers', label: 'For developers' },
]

// One DataDownload per bulk file (gzip CSV and NDJSON, full archive and the
// current Congress), from the shared open-data catalog.
export function openDataDistributions(congress = currentCongress()) {
  const titles = Object.fromEntries(OPEN_DATA_TABLES.map((t) => [t.table, t.title]))
  return openDataFiles(congress).map((f) => ({
    '@type': 'DataDownload',
    name: `${titles[f.table]}, ${f.scope === 'congress' ? `${congress}th Congress` : 'full archive'} (${f.format === 'csv' ? 'CSV' : 'NDJSON'}, gzip)`,
    encodingFormat: f.format === 'csv' ? 'text/csv' : 'application/x-ndjson',
    fileFormat: 'application/gzip',
    contentUrl: f.url,
  }))
}

const ORG_ID = `${SITE_URL}/#organization`
const SITE_ID = `${SITE_URL}/#website`
const DATASET_ID = `${SITE_URL}/#dataset`

// JSON-LD blocks for `/`: Organization, WebSite, FAQPage, Dataset, one each.
// No SearchAction: /bills does not read a search query parameter, and a
// sitelinks search box that lands on an unfiltered page is worse than none.
// `dateModified` is the ETL's last successful run, when known.
export function homeJsonLd({ dateModified = null } = {}) {
  const org = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORG_ID,
    name: BRAND.name,
    url: `${SITE_URL}/`,
    logo: `${SITE_URL}/capitol-logo.png`,
    description: 'Free, open-source, nonpartisan record of the U.S. Congress: every member, recorded vote and bill, linked to its official source.',
    sameAs: [GITHUB_URL],
  }
  const website = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': SITE_ID,
    name: BRAND.name,
    url: `${SITE_URL}/`,
    description: HOME_DESCRIPTION,
    inLanguage: 'en-US',
    publisher: { '@id': ORG_ID },
  }
  const faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    url: `${SITE_URL}/`,
    mainEntity: LANDING_FAQ.map(({ q, a }) => ({
      '@type': 'Question',
      name: q,
      acceptedAnswer: { '@type': 'Answer', text: a },
    })),
  }
  const dataset = {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': DATASET_ID,
    name: 'BallotWatch U.S. congressional voting record',
    description: 'Every member of the U.S. House and Senate, every recorded roll-call vote since the 119th Congress began, and the bills they voted on, with each member’s position and a link to the official source record. Ingested daily from Congress.gov, the House Clerk and the Senate, with districts from the U.S. Census Bureau and campaign finance from the FEC.',
    url: `${SITE_URL}/`,
    keywords: ['congressional voting record', 'roll call votes', 'U.S. Congress', 'House of Representatives', 'Senate', 'bills', 'legislation'],
    creator: { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
    isAccessibleForFree: true,
    // BallotWatch-derived data is CC0 1.0 (DATA_LICENSE.md); the federal
    // source records are public domain; the code is MIT (not the dataset).
    license: DATA_LICENSE.path,
    usageInfo: `${SITE_URL}/open#download`,
    isBasedOn: [
      'https://www.congress.gov/',
      'https://clerk.house.gov/Votes',
      'https://www.senate.gov/legislative/votes_new.htm',
      'https://www.census.gov/',
      'https://www.fec.gov/',
    ],
    temporalCoverage: '2025-01-03/..',
    spatialCoverage: { '@type': 'Place', name: 'United States' },
    distribution: [
      ...openDataDistributions(),
      { '@type': 'DataDownload', name: 'Open-data manifest: every bulk file with row count, size and SHA-256', encodingFormat: 'application/json', contentUrl: MANIFEST_URL },
      { '@type': 'DataDownload', name: 'Frictionless Data Package: column types, primary and foreign keys', encodingFormat: 'application/json', contentUrl: DATAPACKAGE_URL },
      { '@type': 'DataDownload', name: 'BallotWatch public API: recent roll-call votes (JSON, no key required for GET)', encodingFormat: 'application/json', contentUrl: `${SITE_URL}/api/v1/votes` },
      { '@type': 'DataDownload', name: 'OpenAPI description of the public API', encodingFormat: 'application/yaml', contentUrl: `${SITE_URL}/openapi.yaml` },
    ],
  }
  if (dateModified) dataset.dateModified = dateModified
  return [org, website, faq, dataset]
}

// The same blocks as one @graph, for <SEO schema={...}> on the client (SEO
// adds the @context).
export function homeJsonLdGraph(opts) {
  return {
    '@graph': homeJsonLd(opts).map(({ '@context': _ctx, ...rest }) => rest),
  }
}
