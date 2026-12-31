// HTML for the prerendered record pages. The output is a full document built
// by injecting into the real SPA shell (index.html), so humans get the same
// asset tags the app needs and bots get the record. React replaces #root on
// mount (createRoot().render(), not hydrate), so the markup mirrors the
// masthead from Navigation.jsx and the loaded-state class names of the React
// pages to keep the swap quiet. The roll-call page also embeds its data as
// JSON so the React page can render without refetching.

import { officialRollCallUrl, rollCallPath, TIED } from './rollCallResult.js'
import { billPath, billLabel, SPONSORS_SINCE } from './pages.js'
import { congressOrdinal } from './billCard.js'
import { signedSummary } from './billSummary.js'
import { SITE_ORIGIN as SITE } from './site.js'
import {
  RECORD_VOTE_LIMIT, recordPath, recordHeadline, recordSeatCode, recordSeatTitle,
  recordSummary, recordDate, recordOgImagePath, seatLine, seatPhrase, seatPlace, speakerVotes, speakerVotesPart,
} from '../../shared/memberRecord.js'
import { serviceSentence } from '../../shared/memberService.js'
import { GUEST_LOOKUP_PATH } from '../../shared/access.js'
import { explanationSourceLine } from '../../shared/billExplainer.js'
import { memberPath, parseGivenFamily } from '../../shared/memberSlug.js'
import { absentLine, ballotView, partyLine, partySplit, resultSource, RESULT_SOURCES, sayVote, tieLine, UNNAMED_BALLOT, UNNAMED_MEMBERS, voteHeadline } from '../../shared/voteWords.js'
import { candidateLine } from '../../shared/namedBallot.js'
import { partyAgreement } from '../../shared/latestMemberStats.js'
import { caucusIncluded, votesComparedWith } from '../../shared/caucus.js'
import { memberTally, memberTallySentence, memberFaq, memberFaqJsonLd as faqJsonLd } from '../../shared/memberFaq.js'


export const ordinal = congressOrdinal

export function escapeHtml(s) {
  if (s == null) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Only http(s) URLs may become href/src attributes, even after escaping.
export function safeUrl(u) {
  const s = String(u || '').trim()
  return /^https?:\/\//i.test(s) ? escapeHtml(s) : ''
}

// Raw (unescaped) URL for JSON-LD fields, or undefined when not http(s).
function httpUrl(u) {
  const s = String(u || '').trim()
  return /^https?:\/\//i.test(s) ? s : undefined
}

export function clampText(s, n) {
  if (!s) return ''
  const t = String(s).replace(/\s+/g, ' ').trim()
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t
}

export function fmtDate(d) {
  if (!d) return ''
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return ''
  return dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee',
  TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin',
  WY: 'Wyoming', DC: 'District of Columbia', PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa',
  MP: 'Northern Mariana Islands',
}
export const stateName = (abbr) => STATE_NAMES[abbr] || abbr || ''

function partyShort(p) {
  const s = String(p || '')
  if (/^dem/i.test(s) || s === 'D') return 'D'
  if (/^rep/i.test(s) || s === 'R') return 'R'
  if (/^ind/i.test(s) || s === 'I') return 'I'
  return s.slice(0, 1).toUpperCase()
}

// Same mapping BillDetail.jsx applies to Congress.gov action text, keyed on
// the stage the ETL already classified.
export function stageStatus(stage) {
  switch (stage) {
    case 'enacted': return { label: 'Became law', cls: 'status-enacted' }
    case 'passed_both': return { label: 'Passed House and Senate · awaiting President', cls: 'status-passed-both' }
    case 'passed_house': return { label: 'Passed House · awaiting Senate', cls: 'status-passed' }
    case 'passed_senate': return { label: 'Passed Senate · awaiting House', cls: 'status-passed' }
    case 'committee':
    case 'subcommittee': return { label: 'In committee', cls: 'status-committee' }
    case 'introduced': return { label: 'Introduced', cls: 'status-introduced' }
    default: return stage ? { label: 'In progress', cls: 'status-progress' } : null
  }
}

const COLOPHON_RC = 'Data from Congress.gov, the House Clerk, and the Senate.'

// Mirrors Navigation.jsx so broadsheet.css styles the masthead before React mounts.
export function chrome(inner, above = '') {
  return `<div class="app">${above}<div class="bw bw-masthead is-server"><div class="topbar-wrap"><div class="topbar"><a class="brand" href="/" aria-label="BallotWatch home"><span class="brand-mark"><img src="/capitol-logo.svg" alt="" /></span><span class="brand-name">BallotWatch</span></a><nav class="topnav"><a href="/members">Members</a><a href="/how-it-works">How it works</a><a href="/government">The government</a><a href="/ask-your-ai">Ask your AI</a><a href="/developers">For developers</a></nav><div class="topbar-right"><a class="nav-account" href="/auth" rel="nofollow">Sign in</a><a class="btn-primary btn-sm nav-cta" href="${GUEST_LOOKUP_PATH}">Find my reps</a></div></div></div></div><main class="main-content">${inner}</main></div>`
}

function initials(name) {
  return String(name || '').split(' ').map((n) => n[0]).join('').slice(0, 2)
}

// ---------- member ----------

export function memberMeta(m) {
  const title = `${m.name} Voting Record (${partyShort(m.party)}-${m.state}${m.district ? `-${m.district}` : ''})`
  const seat = seatPhrase(m, stateName)
  const stats = m.stats
  const desc = clampText(
    `${m.name}, ${seat}. ${stats ? `${stats.total_votes} recorded votes in the ${ordinal(stats.congress)} Congress: ${stats.yea_count} yea, ${stats.nay_count} nay, ${Number(stats.present_count) || 0} present, ${stats.not_voting_count} not voting${speakerVotesPart(speakerVotes(stats))}.` : `${m.voteCount} recorded votes.`} Every vote linked to the official roll call.`,
    200,
  )
  return { title, description: desc, canonical: `${SITE}${memberPath(m.id, m.name)}`, ogImage: `${SITE}${recordOgImagePath(m.id)}` }
}

// ---------- member tally sentence and FAQ ----------
// Built in shared/memberFaq.js so PoliticianDetail.jsx renders the same text
// the FAQPage JSON-LD carries.

export { memberTally, memberTallySentence, memberFaq }

function memberFaqHtml(m) {
  const faq = memberFaq(m, { plain: true })
  if (!faq.length) return ''
  return `<section class="pol-editorial pol-faq" aria-labelledby="pol-faq-h"><h2 class="pol-section-title" id="pol-faq-h">Questions About ${escapeHtml(m.name)}</h2>${faq.map(({ q, a }) => `<div class="pol-faq-item"><h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p></div>`).join('')}</section>`
}

function memberFaqJsonLd(m) {
  const block = faqJsonLd(m)
  return block ? [block] : []
}

// A job title is for somebody who holds the job.
const jobTitle = (m) => (m.service.status === 'serving' ? `United States ${recordSeatTitle(m)}` : undefined)

// Membership in the chamber, from the first day without a break to the last.
// Nothing while nobody can say whether they serve.
function chamberRole({ chamber, service }) {
  if (service.status === 'unknown') return undefined
  return {
    '@type': 'OrganizationRole',
    memberOf: { '@type': 'Organization', name: chamber === 'senate' ? 'United States Senate' : 'United States House of Representatives' },
    startDate: service.seatSince,
    endDate: service.until ?? undefined,
  }
}

export function memberJsonLd(m) {
  const meta = memberMeta(m)
  const names = parseGivenFamily(m.name)
  const place = `${stateName(m.state)}${m.chamber === 'house' && m.district ? ` district ${m.district}` : ''}`
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: m.name,
      ...(names ? { givenName: names.givenName, familyName: names.familyName } : {}),
      description: meta.description,
      jobTitle: jobTitle(m),
      identifier: m.id,
      image: httpUrl(m.photo_url),
      url: meta.canonical,
      sameAs: [m.source_url, m.congress_gov_url].map(httpUrl).filter(Boolean),
      workLocation: m.service.status === 'serving' ? { '@type': 'Place', name: place, address: { '@type': 'PostalAddress', addressRegion: m.state, addressCountry: 'US' } } : undefined,
      memberOf: chamberRole(m),
      affiliation: { '@type': 'Organization', name: m.party },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BallotWatch', item: SITE },
        { '@type': 'ListItem', position: 2, name: 'Members', item: `${SITE}/members` },
        { '@type': 'ListItem', position: 3, name: m.name, item: meta.canonical },
      ],
    },
    ...memberFaqJsonLd(m),
  ]
}

function billItemHtml(b) {
  const src = safeUrl(b.source_url)
  return `<li><a href="${escapeHtml(b.path)}">${escapeHtml(b.label)} · ${escapeHtml(clampText(b.title, 140))}</a>${b.introduced_at ? ` · <span class="rc-mono">${escapeHtml(String(b.introduced_at).slice(0, 10))}</span>` : ''}${src ? ` · <a href="${src}" rel="noopener">Congress.gov</a>` : ''}</li>`
}

function billsSectionHtml(title, list, verb) {
  if (!list || !list.items.length) return ''
  const n = list.items.length
  return `<section class="pol-editorial"><h2 class="pol-section-title">${title}</h2><div class="pol-section-label">${Number(list.total) || n} bill${(Number(list.total) || n) === 1 ? '' : 's'} ${verb} since ${SPONSORS_SINCE} · most recent ${n} shown</div><ul class="pol-bills">${list.items.map(billItemHtml).join('')}</ul></section>`
}

// Sponsored bills, then a shorter cosponsored list. Empty when the bill read
// failed (bills is null) or the member has none that pass the bill gate.
export function renderMemberBills(bills) {
  if (!bills) return ''
  return `${billsSectionHtml('Bills They Sponsored', bills.sponsored, 'sponsored')}${billsSectionHtml('Bills They Cosponsored', bills.cosponsored, 'cosponsored')}`
}

export function renderMemberBody(m) {
  const meta = memberMeta(m)
  const stats = m.stats
  const tally = memberTallySentence(m, { plain: true })
  const served = serviceSentence(m.service)
  const facts = stats ? [
    ['Recorded votes', Number(stats.total_votes) || 0],
    ['Yes', Number(stats.yea_count) || 0],
    ['No', Number(stats.nay_count) || 0],
    ['Not voting', Number(stats.not_voting_count) || 0],
    ...(partyAgreement(stats, m) === null ? [] : [[`With most ${votesComparedWith(m.id, m.party)}`, `${partyAgreement(stats, m)}% of yes and no votes${caucusIncluded(m.id, m.party)}`]]),
  ] : []
  // One row per vote, in the class names VoteDashboard.jsx uses: the bill's
  // title leads when it has one, otherwise the question does.
  const rows = m.votes.map((v) => {
    const vp = rollCallPath(v.roll_call_id)
    const bp = v.bill ? billPath(v.bill.id) : null
    const label = v.bill ? escapeHtml(billLabel(v.bill.id)) : ''
    const asked = escapeHtml(v.question || v.roll_call_id || '')
    const question = vp ? `<a href="${vp}">${asked}</a>` : asked
    const src = safeUrl(v.source_url)
    const cls = { yea: 'dash-vote-yea', nay: 'dash-vote-nay', candidate: 'dash-vote-other dash-vote-named' }[String(v.position || '').toLowerCase()] || 'dash-vote-other'
    const title = v.bill?.title ? escapeHtml(clampText(v.bill.title, 90)) : ''
    return `<div class="dash-vote-card"><div class="dash-card-content"><div class="dash-card-meta">${bp ? `<a class="dash-bill-number" href="${bp}">${label}</a>` : ''}<span class="dash-vote-badge ${cls}">${escapeHtml(sayVote(v))}</span><span class="dash-card-date">${escapeHtml(v.voted_at || '')}${src ? ` · <a href="${src}" rel="noopener">Source</a>` : ''}</span></div><h3 class="dash-bill-title">${title || question}</h3>${title ? `<p class="dash-bill-desc">${question}</p>` : ''}</div></div>`
  }).join('')

  const terms = m.terms.slice(0, 12).map((t) =>
    `<li>${[`${ordinal(t.congress)} Congress`, t.chamber === 'senate' ? 'Senate' : 'House', seatPlace(t), t.span].filter(Boolean).map(escapeHtml).join(' · ')}</li>`,
  ).join('')

  const photo = safeUrl(m.photo_url)
  const billsHtml = renderMemberBills(m.bills)
  const photoHtml = photo
    ? `<img class="pol-photo" src="${photo}" alt="${escapeHtml(m.name)}" />`
    : `<div class="pol-photo-placeholder"><span>${escapeHtml(initials(m.name))}</span></div>`

  return chrome(`<article class="pol">
  <header class="pol-masthead sky sky-plain">
    <div class="pol-photo-wrap">${photoHtml}</div>
    <div class="pol-lede">
      <h1 class="pol-name">${escapeHtml(m.name)}</h1>
      <p class="pol-kicker">${escapeHtml(seatLine(m, stateName))}<span class="pol-party"><span> · </span>${escapeHtml(String(m.party || '').replace(/^Democratic$/, 'Democrat'))}</span></p>
      ${served ? `<p class="pol-standfirst">${escapeHtml(served)}</p>` : ''}
      ${tally ? '' : `<p class="pol-standfirst">${escapeHtml(meta.description)}</p>`}
      <div class="pol-actions"><a class="pol-action-btn btn-primary" href="${escapeHtml(recordPath(m.id, m.name))}">Record in 60 seconds</a> <a class="pol-action-btn btn-outline" href="${safeUrl(m.congress_gov_url)}" rel="noopener">Congress.gov</a> <a class="pol-action-btn btn-outline" href="${safeUrl(m.source_url)}" rel="noopener">Bioguide</a></div>
    </div>
  </header>
  ${tally || stats ? `<div class="pol-intro"><div class="pol-say">${tally ? `<p class="pol-standfirst pol-tally">${escapeHtml(tally)}</p>` : ''}</div>${stats ? `<dl class="pol-meta-grid">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}</div>` : ''}
  ${terms ? `<section class="pol-editorial"><h2 class="pol-section-title">Congress History</h2><ul class="pol-terms">${terms}</ul></section>` : ''}
  <section class="pol-editorial">
    <h2 class="pol-section-title">How They Voted</h2>
    <div class="pol-section-label">Voting record · ${Number(m.voteCount) || 0} recorded votes${m.votes.length < m.voteCount ? ` · latest ${m.votes.length} shown` : ''}</div>
    <div class="vote-dashboard"><div class="dash-vote-list">${rows}</div></div>
  </section>
  ${billsHtml}
  ${memberFaqHtml(m)}
  <footer class="rc-colophon">Data from Congress.gov, the House Clerk, and the Senate. ${m.updatedAt ? `Updated ${escapeHtml(fmtDate(m.updatedAt))}.` : ''} <a href="/methodology">Methodology</a> · <a href="/llms.txt">For agents</a></footer>
</article>`)
}

// ---------- record in 60 seconds ----------
// One template for every member (shared/memberRecord.js). The class names
// match MemberRecord.jsx so React's mount replaces the markup in place.

export function recordMeta(r) {
  return {
    title: clampText(`${recordHeadline(r)} (${recordSeatCode(r)})`, 110),
    description: clampText(recordSummary(r, stateName), 200),
    canonical: `${SITE}${recordPath(r.id, r.name)}`,
    ogImage: `${SITE}${recordOgImagePath(r.id)}`,
  }
}

export function recordJsonLd(r) {
  const meta = recordMeta(r)
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'ProfilePage',
      name: meta.title,
      url: meta.canonical,
      dateModified: r.updatedAt || undefined,
      mainEntity: {
        '@type': 'Person',
        name: r.name,
        identifier: r.id,
        jobTitle: jobTitle(r),
        url: `${SITE}${memberPath(r.id, r.name)}`,
        sameAs: [r.sources?.bioguide, r.sources?.congressGov].map(httpUrl).filter(Boolean),
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BallotWatch', item: SITE },
        { '@type': 'ListItem', position: 2, name: r.name, item: `${SITE}${memberPath(r.id, r.name)}` },
        { '@type': 'ListItem', position: 3, name: 'Record in 60 seconds', item: meta.canonical },
      ],
    },
  ]
}

function positionClass(p) {
  return `rc-position rc-position-${String(p || 'unrecorded').toLowerCase().replace(/\s+/g, '-')}`
}

export function renderRecordBody(r) {
  const s = r.stats
  const photo = `https://unitedstates.github.io/images/congress/450x550/${encodeURIComponent(r.id)}.jpg`
  const party = partyShort(r.party)
  const seat = [recordSeatTitle(r), `${stateName(r.state)}${r.district ? ` district ${r.district}` : ''}`].filter(Boolean).map(escapeHtml).join(' · ')

  const facts = s
    ? `<dl class="rec-facts"><div><dt>Recorded votes, ${escapeHtml(ordinal(s.congress))} Congress</dt><dd>${s.total}</dd></div><div><dt>Times they voted</dt><dd>${s.cast}</dd></div><div><dt>Not voting</dt><dd>${s.notVoting} <span class="rec-facts-sub">(${s.notVotingPct}%)</span></dd></div></dl>`
    : `<p class="rec-note">Vote totals for the current Congress are not available yet.</p>`

  const rows = r.recentVotes.map((v) => {
    const q = escapeHtml(v.question || 'Recorded vote')
    const bill = v.bill ? ` <a class="rec-bill" href="${escapeHtml(v.bill.path)}">${escapeHtml(v.bill.label)}</a>` : ''
    const title = v.bill?.title ? `<p class="rec-vote-title">${escapeHtml(clampText(v.bill.title, 110))}</p>` : ''
    const question = v.path ? `<a class="rec-vote-link" href="${escapeHtml(v.path)}">${q}</a>` : q
    const src = safeUrl(v.source_url)
    return `<li><div>${title}<p class="rec-vote-q">${question}${bill}</p><p class="rec-vote-meta"><span>${escapeHtml(recordDate(v.voted_at))}</span>${v.tally ? `<span>${Number(v.tally.yea)} yes, ${Number(v.tally.nay)} no</span>` : ''}<span class="rec-result">${v.result ? `<span class="rc-result rc-result-${escapeHtml(v.resultKind || '')}">${escapeHtml(v.result)}</span>` : '<span class="rec-muted">Not derived</span>'}</span>${src ? `<a class="rec-src" href="${src}" rel="noopener">${v.chamber === 'Senate' ? 'Senate' : 'Clerk'}</a>` : ''}</p></div><strong class="${escapeHtml(positionClass(v.position))}">${escapeHtml(sayVote(v))}</strong></li>`
  }).join('')

  const votesBlock = r.voteCount === 0
    ? `<p class="rec-note">No recorded votes for ${escapeHtml(r.name)} in BallotWatch data yet. A member who took office recently may not have voted on a roll call yet.</p>`
    : `${r.thin ? `<p class="rec-note">${escapeHtml(r.name)} has ${r.voteCount} recorded vote${r.voteCount === 1 ? '' : 's'} so far. All are shown.</p>` : ''}<ul class="rec-table">${rows}</ul>`

  return chrome(`<article class="rec">
  <header class="rec-head sky sky-plain">
    <img class="rec-photo" src="${photo}" alt="${escapeHtml(r.name)}" width="190" height="231" />
    <div class="rec-id">
      <h1 class="rec-name">${escapeHtml(r.name)}</h1>
      <p class="rec-seat">${seat} · ${r.chamber === 'senate' ? 'Senate' : 'House'} · <span class="rec-party rec-party-${escapeHtml(party.toLowerCase())}">${escapeHtml(party)}</span></p>
      ${r.serviceLine ? `<p class="rec-since">${escapeHtml(r.serviceLine)}</p>` : ''}
      <div class="rec-actions"><a class="rc-action-btn btn-primary" href="${escapeHtml(memberPath(r.id, r.name))}">Full record</a><button type="button" class="rc-action-btn btn-outline" disabled>Copy link</button></div>
    </div>
  </header>
  ${facts}
  <section class="rec-section">
    <h2 class="rec-title">${r.voteCount ? `${r.recentVotes.length} Most Recent Recorded Vote${r.recentVotes.length === 1 ? '' : 's'}` : 'Recorded Votes'}</h2>
    ${votesBlock}
  </section>
  <footer class="rec-colophon">
    <p>Every member's card uses this same template and the same facts. The votes listed are the ${RECORD_VOTE_LIMIT} most recent on record, not a selection. ${RESULT_SOURCES}</p>
    <p>${r.updatedAt ? `Data recorded through ${escapeHtml(fmtDate(r.updatedAt))}. ` : ''}Sources: <a href="${safeUrl(r.sources.congressGov)}" rel="noopener">Congress.gov</a> · <a href="${safeUrl(r.sources.bioguide)}" rel="noopener">Bioguide</a> · <a href="${safeUrl(r.sources.chamberVotes)}" rel="noopener">${r.chamber === 'senate' ? 'Senate.gov roll call votes' : 'House Clerk roll call votes'}</a> · <a href="/methodology">Methodology</a></p>
  </footer>
</article>`)
}

// ---------- roll call ----------

export function rollCallMeta(rc) {
  const subject = rc.bill ? `${billLabel(rc.bill.id)}${rc.bill.title ? `: ${clampText(rc.bill.title, 80)}` : ''}` : (rc.description ? clampText(rc.description, 90) : '')
  const title = `${rc.chamber} Roll Call ${rc.roll} (${ordinal(rc.congress)} Congress)${rc.question ? `: ${rc.question}` : ''}${subject ? ` on ${subject}` : ''}`
  const t = rc.tally
  const desc = clampText(
    `${rc.chamber} vote ${rc.roll}, session ${rc.session} of the ${ordinal(rc.congress)} Congress${rc.voted_at ? `, ${fmtDate(rc.voted_at)}` : ''}. ${rc.question || 'Recorded vote'}${subject ? ` on ${subject}` : ''}. ${t ? `${t.yea} yea, ${t.nay} nay${rc.result ? `, ${rc.result.toLowerCase()}` : ''}.` : rc.ballot?.recorded ? `${rc.result}: ${candidateLine(rc.ballot.candidates)}.` : ''} How every member voted, linked to the official record.`,
    200,
  )
  return { title: clampText(title, 110), description: desc, canonical: `${SITE}${rollCallPath(rc.id)}` }
}

export function rollCallJsonLd(rc) {
  const meta = rollCallMeta(rc)
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: meta.title,
      description: meta.description,
      startDate: rc.voted_at || undefined,
      location: { '@type': 'Place', name: rc.chamber === 'Senate' ? 'United States Senate' : 'United States House of Representatives' },
      organizer: { '@type': 'GovernmentOrganization', name: 'United States Congress' },
      url: meta.canonical,
      sameAs: httpUrl(rc.source_url),
      about: rc.bill ? { '@type': 'Legislation', name: rc.bill.title || billLabel(rc.bill.id), legislationIdentifier: billLabel(rc.bill.id), url: httpUrl(rc.bill.source_url) } : undefined,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BallotWatch', item: SITE },
        { '@type': 'ListItem', position: 2, name: 'This week', item: `${SITE}/this-week` },
        { '@type': 'ListItem', position: 3, name: `${rc.chamber} roll call ${rc.roll}`, item: meta.canonical },
      ],
    },
  ]
}

export function renderRollCallBody(rc) {
  const t = rc.tally
  const bp = rc.bill ? billPath(rc.bill.id) : null
  const headline = voteHeadline(rc)
  const party = partySplit(rc.votes, rc.party, rc.tally)
  const label = rc.bill ? billLabel(rc.bill.id) : ''
  const billLink = rc.bill && bp ? `<a href="${bp}">${escapeHtml(label)}</a>` : ''
  const seat = (m) => [m.party, `${stateName(m.state)}${m.district && String(m.district) !== '0' ? ` ${m.district}` : ''}`].filter(Boolean).join(', ')
  const rows = rc.votes.map((v) => `<li><i class="rc-face"></i><span><a href="${escapeHtml(memberPath(v.member.id, v.member.name))}">${escapeHtml(v.member.name)}</a><small>${escapeHtml(seat(v.member))}</small></span><strong class="rc-position rc-position-${escapeHtml(String(v.position).toLowerCase().replace(/\s+/g, '-'))}">${escapeHtml(sayVote(v))}</strong></li>`).join('')
  const ballot = rc.ballot || null
  const named = ballot?.recorded ? ballotView(ballot, rc.votes) : null
  const src = safeUrl(rc.source_url)
  const billSrc = safeUrl(rc.bill?.source_url)
  const standfirst = headline.billLeads
    ? `${escapeHtml(headline.asked)}${billLink ? ` on ${billLink}` : ''}`
    : billLink ? `On ${billLink}${rc.bill.title || rc.description ? `: ${escapeHtml(rc.bill.title || rc.description)}` : ''}` : escapeHtml(rc.description || '')
  const tied = tieLine(rc)
  const tie = tied ? `<p class="rc-tie">${rc.result === TIED && src ? `<a href="${src}" target="_blank" rel="noopener noreferrer">${tied}</a>` : tied}</p>` : ''
  const side = (n, word, cls, line) => `<div><p class="crowd-count ${cls}"><span>${n}</span> <span class="crowd-word">${word}</span></p><p class="crowd-who">${escapeHtml(line)}</p></div>`

  // Same control row RollCallPage.jsx renders, so mounting replaces it in
  // place instead of pushing the list down.
  const filter = `<div class="rc-filter${named ? ' rc-filter-named' : ''}"><input type="search" placeholder="Filter by name or state" aria-label="Filter members by name or state" disabled /><div class="rc-filter-positions" role="group" aria-label="Filter by vote"><button type="button" class="btn-toggle is-active" disabled>All</button>${(named ? named.names : ['Yes', 'No']).map((n) => `<button type="button" class="btn-toggle" disabled>${escapeHtml(n)}</button>`).join('')}<button type="button" class="btn-toggle" disabled>Present</button><button type="button" class="btn-toggle" disabled>Not voting</button></div></div>`

  // A ballot by name: the same markup RollCallPage.jsx draws.
  const namedCount = named
    ? `<div class="rc-count rc-count-named">${named.lead.map((c) => side(c.votes, escapeHtml(c.candidate), 'rc-candidate', c.who)).join('')}${named.rest ? `<p class="rc-absent rc-others">${escapeHtml(named.rest)}</p>` : ''}${absentLine(ballot) ? `<p class="rc-absent">${absentLine(ballot)}</p>` : ''}</div><p class="rc-result rc-result-${escapeHtml(rc.resultKind || '')}">${escapeHtml(rc.result)}</p>${named.note ? `<p class="rc-note">${named.note}</p>` : ''}`
    : `<p class="rc-note">${UNNAMED_BALLOT}</p>`

  return chrome(`<article class="rc">
  <header class="rc-masthead sky sky-long">
    <h1 class="rc-title">${escapeHtml(headline.title)}</h1>
    <p class="rc-standfirst">${standfirst}</p>
    <p class="rc-kicker">${escapeHtml(rc.chamber)}${rc.voted_at ? ` · ${escapeHtml(fmtDate(rc.voted_at))}` : ''} · Roll call ${rc.roll} · Session ${rc.session} · ${escapeHtml(ordinal(rc.congress))} Congress</p>
  </header>
  <section class="rc-tally" aria-label="The count">
    ${ballot ? namedCount : t ? `<div class="rc-count">${side(t.yea, 'Yes', 'rc-yea', partyLine(party, 'yea'))}${side(t.nay, 'No', 'rc-nay', partyLine(party, 'nay'))}<div class="rc-tally-bar" aria-hidden="true"><span class="rc-tally-yea" style="flex-grow:${t.yea}"></span><span class="rc-tally-nay" style="flex-grow:${t.nay}"></span></div>${absentLine(t) ? `<p class="rc-absent">${absentLine(t)}</p>` : ''}</div>${rc.result ? `<p class="rc-result rc-result-${escapeHtml(rc.resultKind || '')}">${escapeHtml(rc.result)}</p>${tie}` : ''}` : '<p class="rc-muted">Tally not yet recorded.</p>'}
    <div class="rc-actions">${src ? `<a class="rc-action-btn btn-outline btn-sm" href="${src}" target="_blank" rel="noopener noreferrer">Official record</a>` : ''}${billSrc ? `<a class="rc-action-btn btn-outline btn-sm" href="${billSrc}" target="_blank" rel="noopener noreferrer">Bill on Congress.gov</a>` : ''}</div>
  </section>
  <section class="rc-section">
    <h2 class="rc-section-title">How Each Member Voted</h2>
    ${ballot && !named ? `<p class="rc-note">${src ? `<a href="${src}" target="_blank" rel="noopener noreferrer">${UNNAMED_MEMBERS}</a>` : UNNAMED_MEMBERS}</p>` : rows ? `${filter}<ul class="rc-list${named ? ' rc-list-named' : ''}">${rows}</ul>` : '<p class="rc-muted">Member-level votes for this roll call have not been ingested yet.</p>'}
  </section>
  <footer class="rc-colophon">${COLOPHON_RC} ${resultSource(rc)} <a href="/methodology">Methodology</a> · <a href="/llms.txt">For agents</a></footer>
</article>`)
}

// ---------- bill ----------

export function billMeta(b) {
  const title = `${b.label}: ${clampText(b.title, 90)} (${ordinal(b.congress)} Congress)`
  const latest = b.rollCalls[0]
  const desc = signedSummary(b, 200, clampText) || clampText(
    `${b.label}, ${String(b.title || '').replace(/\.$/, '')}.${latest?.tally ? ` Latest vote: ${latest.chamber} ${latest.tally.yea} yea, ${latest.tally.nay} nay${latest.result ? `, ${latest.result.toLowerCase()}` : ''}.` : ''} Source-linked record on BallotWatch.`,
    200,
  )
  return { title: clampText(title, 110), description: desc, canonical: `${SITE}${billPath(b.id)}` }
}

// Text by AI says so here too: a machine reads this field on its own.
function billAbstract(b) {
  if (!b.summary) return undefined
  return b.summary_source === 'crs' ? clampText(b.summary, 500) : `${b.summary} ${explanationSourceLine(b.explanation.source)}`
}

export function billJsonLd(b) {
  const meta = billMeta(b)
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Legislation',
      name: b.title,
      legislationIdentifier: b.label,
      legislationType: b.billType.toUpperCase(),
      legislationDate: b.introduced_at || undefined,
      legislationLegalForce: b.legislative_stage === 'enacted' ? 'InForce' : undefined,
      url: meta.canonical,
      sameAs: httpUrl(b.source_url),
      abstract: billAbstract(b),
      author: b.sponsor ? { '@type': 'Person', name: b.sponsor.name, url: `${SITE}${memberPath(b.sponsor.id, b.sponsor.name)}` } : undefined,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'BallotWatch', item: SITE },
        { '@type': 'ListItem', position: 2, name: b.label, item: meta.canonical },
      ],
    },
  ]
}

function renderExplanation(e) {
  if (!e) return ''
  const src = safeUrl(e.source?.url)
  const points = (e.keyPoints || []).map((k) => `<li>${escapeHtml(k)}</li>`).join('')
  return `<section class="bill-ai-card"><h2 class="bill-ai-label">The Bill, In Plain English</h2><p class="bill-ai-byline">${escapeHtml(explanationSourceLine(e.source))}${src ? ` <a href="${src}" target="_blank" rel="noopener noreferrer">Read the text</a>` : ''}</p><div class="bill-ai-prose"><p>${escapeHtml(e.summary)}</p>${(e.paragraphs || []).map((p) => `<p>${escapeHtml(p)}</p>`).join('')}</div>${points ? `<h3 class="bill-ai-points-title">What it does</h3><ul class="bill-ai-points">${points}</ul>` : ''}</section>`
}

export function renderBillBody(b) {
  const votes = b.rollCalls.map((r) => {
    const p = rollCallPath(r.id)
    const asked = escapeHtml(r.question || 'Recorded vote')
    const t = r.tally
    return `<li class="bill-tally-card"><div class="bill-tally-chamber">${escapeHtml(r.chamber || '')}</div>${r.voted_at ? `<div class="bill-tally-date">${escapeHtml(fmtDate(r.voted_at))}</div>` : ''}<div class="bill-tally-question">${p ? `<a href="${p}">${asked}</a>` : asked}</div>${t ? `<div class="bill-tally-counts"><span><b>${t.yea}</b> Yes</span><span><b>${t.nay}</b> No</span></div><div class="bill-tally-bar" aria-hidden="true"><div class="bill-tally-bar-yea" style="flex:${t.yea}"></div><div class="bill-tally-bar-nay" style="flex:${t.nay}"></div></div>${r.result ? `<div class="bill-tally-result-row"><span class="bill-tally-result ${escapeHtml(r.resultKind || '')}">${escapeHtml(r.result)}</span>${r.result === TIED ? ` <a href="${officialRollCallUrl(r.id)}" target="_blank" rel="noopener noreferrer">Official record</a>` : ''}</div>` : ''}` : ''}</li>`
  }).join('')
  const status = stageStatus(b.legislative_stage)
  const src = safeUrl(b.source_url)

  return chrome(`<article class="bill-detail">
  <header class="bill-masthead sky sky-plain sky-long">
    <h1 class="bill-masthead-title">${escapeHtml(b.title)}</h1>
    <div class="bill-id-row"><span class="bill-masthead-id">${escapeHtml(b.label)}</span> <span class="bill-masthead-congress">${escapeHtml(ordinal(b.congress))} Congress</span>${status ? ` <span class="bill-status-wrap"><span class="bill-status-pill ${escapeHtml(status.cls)}">${escapeHtml(status.label)}</span></span>` : ''}</div>
    <p class="bill-masthead-byline">${b.sponsor ? `<span>Sponsored by <a class="bill-byline-sponsor" href="${escapeHtml(memberPath(b.sponsor.id, b.sponsor.name))}">${escapeHtml(b.sponsor.name)}</a>${b.sponsor.party ? ` <span class="bill-byline-party">${escapeHtml(b.sponsor.party)}-${escapeHtml(b.sponsor.state || '')}</span>` : ''}</span>` : ''}${b.introduced_at ? ` <span>introduced ${escapeHtml(fmtDate(b.introduced_at))}</span>` : ''}${b.policy_area ? ` <span>topic ${escapeHtml(b.policy_area)}</span>` : ''}</p>
    <div class="bill-masthead-actions">${src ? `<a class="bill-action-btn btn-outline" href="${src}" target="_blank" rel="noopener noreferrer">Congress.gov</a>` : ''}</div>
  </header>
  <div class="bill-layout"><div class="bill-main">
    ${renderExplanation(b.explanation)}
    ${b.crs_summary ? `<section class="bill-editorial-section"><div class="bill-section-label">Official CRS summary</div><div class="bill-summary-body">${escapeHtml(b.crs_summary).split(/\n{2,}/).map((p) => `<p>${p}</p>`).join('')}</div></section>` : ''}
    <section class="bill-editorial-section"><h2 class="bill-section-title">How The House And Senate Voted</h2>${votes ? `<ul class="bill-tally-grid">${votes}</ul>` : '<p>No recorded floor vote yet.</p>'}</section>
  </div></div>
  <footer class="rc-colophon">Data from Congress.gov. Plain-English explanations are written by AI from the official source they name; summaries are the official CRS text. ${b.updatedAt ? `Updated ${escapeHtml(fmtDate(b.updatedAt))}.` : ''} <a href="/methodology">Methodology</a> · <a href="/llms.txt">For agents</a></footer>
</article>`)
}

// ---------- shell injection ----------

// Every replacement uses a function replacer so `$&`, `$'` and friends in the
// record text are inserted literally instead of being read as patterns.
function put(html, pattern, value) {
  return html.replace(pattern, () => value)
}

function jsonScript(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

function pathOf(url) {
  try { return new URL(url).pathname } catch { return '/' }
}

export function injectIntoShell(shell, { title, description, canonical, robots, ogType = 'article', ogImage = null, jsonLd = [], body, pageData = null }) {
  let html = String(shell)
  const t = escapeHtml(title)
  const d = escapeHtml(description)
  const c = escapeHtml(canonical)
  html = put(html, /<title>[\s\S]*?<\/title>/i, `<title>${t}</title>`)
  html = put(html, /<meta name="description" content="[^"]*"\s*\/?>/i, `<meta name="description" content="${d}" />`)
  // A page with no canonical (the not-found body) drops the homepage's.
  html = canonical
    ? put(html, /<link rel="canonical" href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${c}" />`)
    : html.replace(/\s*<link rel="canonical" href="[^"]*"\s*\/?>/i, '')
  html = put(html, /<meta property="og:type" content="[^"]*"\s*\/?>/i, `<meta property="og:type" content="${escapeHtml(ogType)}" />`)
  html = canonical
    ? put(html, /<meta property="og:url" content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${c}" />`)
    : html.replace(/\s*<meta property="og:url" content="[^"]*"\s*\/?>/i, '')
  html = put(html, /<meta property="og:title" content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${t}" />`)
  html = put(html, /<meta property="og:description" content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${d}" />`)
  html = put(html, /<meta name="twitter:title" content="[^"]*"\s*\/?>/i, `<meta name="twitter:title" content="${t}" />`)
  html = put(html, /<meta name="twitter:description" content="[^"]*"\s*\/?>/i, `<meta name="twitter:description" content="${d}" />`)
  if (ogImage) {
    // The shell states the default image's size and alt; drop them first.
    html = html.replace(/\s*<meta property="og:image:(?:width|height|alt)" content="[^"]*"\s*\/?>/gi, '')
    const img = escapeHtml(ogImage)
    // A generated image: state its size so Facebook and LinkedIn can lay out
    // the preview on the first share instead of waiting to fetch the image.
    html = put(html, /<meta property="og:image" content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${img}" />\n    <meta property="og:image:width" content="1200" />\n    <meta property="og:image:height" content="630" />\n    <meta property="og:image:alt" content="${t}" />`)
    html = put(html, /<meta name="twitter:image" content="[^"]*"\s*\/?>/i, `<meta name="twitter:image" content="${img}" />`)
  }
  html = put(html, /<meta name="robots" content="[^"]*"\s*\/?>/i, `<meta name="robots" content="${escapeHtml(robots || 'index, follow')}" />`)
  // Replace the generic WebApplication block with page-specific JSON-LD.
  html = put(html, /<script type="application\/ld\+json">[\s\S]*?<\/script>/i, '')
  // data-bw-ssr names the path these blocks describe, so SEO.jsx can skip
  // duplicating them on first mount and drop them after client navigation.
  const ssrPath = escapeHtml(canonical ? pathOf(canonical) : '/')
  const ld = jsonLd.map((obj) => `<script type="application/ld+json" data-bw-ssr="${ssrPath}">${jsonScript(obj)}</script>`).join('\n')
  const data = pageData ? `<script type="application/json" id="__bw_page">${jsonScript(pageData)}</script>\n` : ''
  html = put(html, /<\/head>/i, `${ld}\n${data}</head>`)
  html = put(html, /<div id="root"><\/div>/i, `<div id="root">${body}</div>`)
  return html
}

export function renderPage(shell, data) {
  let meta, jsonLd, body
  if (data.kind === 'member') { meta = memberMeta(data); jsonLd = memberJsonLd(data); body = renderMemberBody(data) }
  else if (data.kind === 'record') { meta = recordMeta(data); jsonLd = recordJsonLd(data); body = renderRecordBody(data) }
  else if (data.kind === 'vote') { meta = rollCallMeta(data); jsonLd = rollCallJsonLd(data); body = renderRollCallBody(data) }
  else { meta = billMeta(data); jsonLd = billJsonLd(data); body = renderBillBody(data) }
  return injectIntoShell(shell, {
    ...meta,
    ogType: data.kind === 'member' || data.kind === 'record' ? 'profile' : 'article',
    robots: data.indexable ? 'index, follow' : 'noindex, follow',
    jsonLd,
    body,
    // The React roll-call and record pages read this and skip their own fetch.
    pageData: data.kind === 'vote' || data.kind === 'record' ? data : null,
  })
}
