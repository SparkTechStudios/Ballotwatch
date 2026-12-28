// Server-rendered homepage (`/`) and static info pages (`/about`,
// `/how-it-works`, ...). Same approach as the record pages in renderPage.js:
// inject into the real SPA shell inside #root, so crawlers and agents that do
// not run JavaScript read the page and React replaces it on mount. Every vote
// shown here comes from getHomeVotes(); nothing is invented, and the section
// is left out when that read failed.

import { chrome, escapeHtml, injectIntoShell, fmtDate, clampText, ordinal } from './renderPage.js'
import { officialRollCallUrl, rollCallPath, TIED } from './rollCallResult.js'
import { memberPath } from '../../shared/memberSlug.js'
import { breakSeat, PARTY_BREAKS_SHOWN } from '../../shared/partyBreaks.js'
import { resultBasis, resultMarkdown } from '../../shared/voteWords.js'
import { SITE_ORIGIN as SITE } from './site.js'
import { staticPageTitle } from './staticPages.js'
import { staticContent } from './staticContent.js'
import { BRAND } from '../../src/config/brand.js'
import { CTA_LABEL, lookupHref } from '../../src/config/cta.js'
import { LANDING_FAQ } from '../../src/data/landingFaq.js'
import { FEATURED_VOTE, FEATURED_VOTES } from '../../src/data/featuredVote.js'
import { newSenatorsCopy } from '../../src/data/newCongress.js'
import { ASKED_ON, HOME_EXAMPLE } from '../../src/data/askYourAi.js'
import { candidateLine } from '../../shared/namedBallot.js'
import {
  HOME_TITLE, HOME_DESCRIPTION, HOME_ABOUT, HOME_FEATURES, HOME_LINKS, DEFAULT_OG_IMAGE, homeJsonLd,
  HOME_H1, HOME_MISSION,
} from '../../src/data/homeSeo.js'

// ---------- shared vote phrasing ----------

export function voteSummary(v) {
  const parts = []
  if (v.tally) parts.push(`${v.tally.yea} yes, ${v.tally.nay} no`)
  if (v.candidates) parts.push(candidateLine(v.candidates))
  if (v.result) parts.push(v.result)
  return parts.join(' · ')
}

// Next to a Senate tie we cannot settle: the record that does.
export function tiedLink(v) {
  return v.result === TIED ? ` · <a href="${escapeHtml(officialRollCallUrl(v.id))}" rel="noopener noreferrer">Official record</a>` : ''
}

export function voteHeading(v) {
  return v.question || v.description || 'Recorded vote'
}

// ---------- homepage ----------

export function homeMeta() {
  return { title: HOME_TITLE, description: HOME_DESCRIPTION, canonical: `${SITE}/` }
}

// The only member the vote data names is the bill's sponsor, already read with
// the bill. Linked to their member page; left out when the bill has none.
function sponsorHtml(v) {
  const sp = v.bill?.sponsor
  if (!sp?.id || !sp?.name) return ''
  return `<p class="home-vote-sponsor">Sponsor: <a href="${escapeHtml(memberPath(sp.id, sp.name))}">${escapeHtml(sp.name)}</a></p>`
}

// Members who voted against their party on this vote (shared/partyBreaks.js),
// each linked to their member page. Left out when nobody did or the read failed.
function partyBreaksHtml(v) {
  const list = v.partyBreaks
  if (!list?.length) return ''
  const shown = list.slice(0, PARTY_BREAKS_SHOWN)
    .map((m) => `<a href="${escapeHtml(memberPath(m.id, m.name))}">${escapeHtml(m.name)}</a> (${escapeHtml(breakSeat(m))})`)
    .join(', ')
  const more = list.length > PARTY_BREAKS_SHOWN ? `, and ${list.length - PARTY_BREAKS_SHOWN} more` : ''
  return `<p class="home-vote-breaks">Voted against their party: ${shown}${more}</p>`
}

function latestVoteHtml(v) {
  const path = rollCallPath(v.id)
  const bill = v.bill
    ? ` on ${v.bill.path ? `<a href="${escapeHtml(v.bill.path)}">${escapeHtml(v.bill.label)}</a>` : escapeHtml(v.bill.label)}`
    : ''
  const standfirst = v.bill?.title || (v.description && v.description !== v.question ? v.description : '')
  const breaks = partyBreaksHtml(v)
  return `<section class="home-latest" aria-labelledby="home-latest-h">
      <h2 id="home-latest-h">The Latest Recorded Vote</h2>
      <p class="home-vote-meta">${escapeHtml(v.chamber)} roll call ${v.roll} · ${escapeHtml(ordinal(v.congress))} Congress${v.voted_at ? ` · ${escapeHtml(fmtDate(v.voted_at))}` : ''}</p>
      <p class="home-vote-question"><a href="${path}">${escapeHtml(voteHeading(v))}</a>${bill}</p>
      ${standfirst ? `<p class="home-vote-standfirst">${escapeHtml(clampText(standfirst, 220))}</p>` : ''}
      ${sponsorHtml(v)}
      <p class="home-vote-tally">${escapeHtml(voteSummary(v))}${tiedLink(v)}</p>${breaks ? `\n      ${breaks}` : ''}
      <p><a href="${path}">How each member voted</a> · <a href="${path}#tell-your-rep">Write to your rep about this vote</a></p>
    </section>`
}

export function recentVotesHtml(list, { more = true } = {}) {
  const items = list.map((v) => {
    const path = rollCallPath(v.id)
    const bill = v.bill ? ` · ${v.bill.path ? `<a href="${escapeHtml(v.bill.path)}">${escapeHtml(v.bill.label)}</a>` : escapeHtml(v.bill.label)}` : ''
    const summary = voteSummary(v)
    return `<li><a href="${path}">${escapeHtml(v.chamber)} roll call ${v.roll}: ${escapeHtml(voteHeading(v))}</a>${bill}${v.voted_at ? ` · ${escapeHtml(fmtDate(v.voted_at))}` : ''}${summary ? ` · ${escapeHtml(summary)}` : ''}${tiedLink(v)}</li>`
  }).join('')
  return `<section class="home-recent" aria-labelledby="home-recent-h">
      <h2 id="home-recent-h">Recent Roll Calls</h2>
      <ol>${items}</ol>
      ${more ? '<p><a href="/this-week">This week on the floor</a></p>' : ''}
    </section>`
}

// The vote the page opens with (Landing.jsx draws it as 100 portraits).
function featuredVoteHtml() {
  const v = FEATURED_VOTE
  const names = (side) => FEATURED_VOTES.filter((s) => s.vote === side)
  const absent = names('absent').length
  return `<section class="home-copy" aria-labelledby="home-vote-h">
      <h2 id="home-vote-h">${escapeHtml(v.title)}</h2>
      <p class="home-vote-meta">The ${escapeHtml(v.chamber)}, ${escapeHtml(v.date)}</p>
      <p class="home-vote-question">${names('yes').length} yes, ${names('no').length} no${absent ? `, ${absent} did not vote` : ''}</p>
      <h3>What The Bill Does</h3>
      ${v.does.map(([lead, rest]) => `<p><b>${escapeHtml(lead)}</b>${escapeHtml(rest)}</p>`).join('')}
      <p>Plain English summary, written by AI from the <a href="${v.billPath}">bill text</a>. Count from the <a href="${escapeHtml(v.source)}">official Senate record</a>.</p>
      <p><a href="${v.path}">See the full vote</a></p>
    </section>`
}

function newSenatorsHtml() {
  const copy = newSenatorsCopy()
  return `<section class="home-copy" aria-labelledby="home-incoming-h">
      <h2 id="home-incoming-h">${escapeHtml(copy.title)}</h2>
      <p>${escapeHtml(copy.body)} <a href="/incoming-congress">${escapeHtml(copy.link)}</a></p>
    </section>`
}

// Claude's own answer, in the little Markdown it wrote: **bold** and [links](address).
function askHtml() {
  const answer = HOME_EXAMPLE.answer.split('\n\n').map((text) => `<p>${escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[(.+?)\]\((.+?)\)/g, '<a href="$2">$1</a>')}</p>`).join('')
  return `<section class="home-copy" aria-labelledby="home-ask-h">
      <h2 id="home-ask-h">A Question To Claude</h2>
      <p><strong>${escapeHtml(HOME_EXAMPLE.question)}</strong></p>
      ${answer}
      <p>Claude’s answer on ${ASKED_ON}, word for word, with only BallotWatch connected. <a href="/ask-your-ai">Connect your AI</a></p>
    </section>`
}

export function renderHomeBody(data) {
  const votes = data.votes
  const latest = votes?.latest || null
  const recent = votes?.recent || []
  const recorded = data.updatedAt ? fmtDate(data.updatedAt) : ''
  const features = HOME_FEATURES.map((f) => `<li><h3>${escapeHtml(f.title)}</h3><p>${escapeHtml(f.body)}</p><a href="${escapeHtml(f.href)}">${escapeHtml(f.label)}</a></li>`).join('')
  const faq = LANDING_FAQ.map(({ q, a }) => `<div class="home-faq-item"><h3>${escapeHtml(q)}</h3><p>${escapeHtml(a)}</p></div>`).join('')
  const links = HOME_LINKS.map((l) => `<a href="${escapeHtml(l.href)}">${escapeHtml(l.label)}</a>`).join(' · ')

  // "Congress, <span>In Plain English.</span>": the second half drops to its own line on a phone.
  const heroTitle = escapeHtml(HOME_H1).replace(/, (.+)$/, ', <span>$1</span>')

  return chrome(`<div class="bw landing">
  <section class="hero sky">
    <div class="hero-inner">
      <h1 class="hero-title">${heroTitle}</h1>
      <p class="hero-mission">${escapeHtml(HOME_MISSION)}</p>
      <form class="zip-field" action="/find-my-representative"><input name="zip" placeholder="ZIP code" aria-label="ZIP code" disabled /><a class="btn-primary" href="${escapeHtml(lookupHref(''))}">${escapeHtml(CTA_LABEL)}</a></form>
      <p class="zip-field-note"></p>
    </div>
    <div class="hero-building"><picture><source media="(max-width: 760px)" srcset="/sky/capitol-phone.webp" /><img src="/sky/capitol-2000.webp" srcset="/sky/capitol-2000.webp 2000w, /sky/capitol-3360.webp 3360w" sizes="max(107vw, 1500px)" width="3360" height="2799" alt="The United States Capitol under a deep blue sky" /></picture></div>
  </section>
  ${featuredVoteHtml()}
  ${latest ? latestVoteHtml(latest) : ''}
  ${recent.length ? recentVotesHtml(recent, { more: false }) : ''}
  <section class="home-features" aria-labelledby="home-features-h">
    <h2 id="home-features-h">Members and Votes</h2>
    <ul>${features}</ul>
  </section>
  ${askHtml()}
  ${newSenatorsHtml()}
  <section class="home-faq" aria-labelledby="home-faq-h">
    <h2 id="home-faq-h">Common Questions</h2>
    ${faq}
  </section>
  <footer class="home-links">${links} · <a href="/llms.txt">For agents</a>${recorded ? `<p class="home-updated">Data updated ${escapeHtml(recorded)}.</p>` : ''}</footer>
</div>`)
}

export function renderHomePage(shell, data) {
  return injectIntoShell(shell, {
    ...homeMeta(),
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    robots: 'index, follow',
    jsonLd: homeJsonLd({ dateModified: data.updatedAt || null }),
    body: renderHomeBody(data),
  })
}

function mdCell(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
}

export function homeMarkdown(data) {
  const latest = data.votes?.latest || null
  const recent = data.votes?.recent || []
  const lines = [
    `# ${BRAND.name}: ${HOME_H1}`,
    '',
    HOME_ABOUT,
    '',
    `- Canonical: ${SITE}/`,
    `- Mission: ${HOME_MISSION}`,
  ]
  if (data.updatedAt) lines.push(`- Data updated: ${data.updatedAt}`)
  if (latest) {
    lines.push('', '## Latest recorded vote', '')
    lines.push(`- ${latest.chamber} roll call ${latest.roll}, ${ordinal(latest.congress)} Congress${latest.voted_at ? `, ${latest.voted_at}` : ''}`)
    lines.push(`- Question: ${voteHeading(latest)}`)
    if (latest.bill) lines.push(`- Bill: ${latest.bill.path ? `[${latest.bill.label}](${SITE}${latest.bill.path})` : latest.bill.label}${latest.bill.title ? ` ${latest.bill.title}` : ''}`)
    if (latest.bill?.sponsor) lines.push(`- Sponsor: [${latest.bill.sponsor.name}](${SITE}${memberPath(latest.bill.sponsor.id, latest.bill.sponsor.name)})`)
    if (latest.tally) lines.push(`- Tally: ${latest.tally.yea} yea, ${latest.tally.nay} nay`)
    if (latest.candidates) lines.push(`- Votes by name: ${candidateLine(latest.candidates)}`)
    if (latest.result) lines.push(`- Result (${resultBasis(latest)}): ${resultMarkdown(latest)}`)
    lines.push(`- Every member's vote: ${SITE}${rollCallPath(latest.id)}`)
  }
  if (recent.length) {
    lines.push('', '## Recent roll calls', '', '| Date | Roll call | Question | Bill | Tally | Result |', '|---|---|---|---|---|---|')
    for (const v of recent) {
      lines.push(`| ${mdCell(v.voted_at)} | [${mdCell(`${v.chamber} ${v.roll}`)}](${SITE}${rollCallPath(v.id)}) | ${mdCell(voteHeading(v))} | ${v.bill ? (v.bill.path ? `[${mdCell(v.bill.label)}](${SITE}${v.bill.path})` : mdCell(v.bill.label)) : ''} | ${v.tally ? `${v.tally.yea}-${v.tally.nay}` : mdCell(candidateLine(v.candidates))} | ${mdCell(resultMarkdown(v))} |`)
    }
  }
  lines.push('', '## What you can do', '')
  for (const f of HOME_FEATURES) lines.push(`- **${f.title}** (${SITE}${f.href}): ${f.body}`)
  lines.push('', '## A question to Claude', '', `**${HOME_EXAMPLE.question}**`, '', HOME_EXAMPLE.answer, '', `Claude's answer on ${ASKED_ON}, word for word, with only BallotWatch connected. ${SITE}/ask-your-ai`)
  lines.push('', '## FAQ', '')
  for (const { q, a } of LANDING_FAQ) lines.push(`### ${q}`, '', a, '')
  lines.push('## More', '')
  for (const l of HOME_LINKS) lines.push(`- ${l.label}: ${SITE}${l.href}`)
  lines.push('', `Record URL patterns, API and MCP: ${SITE}/llms.txt`)
  return lines.join('\n') + '\n'
}

// ---------- static info pages ----------

export function staticMeta(data) {
  return { title: staticPageTitle(data.page), description: data.page.description, canonical: `${SITE}${data.path}` }
}

export function renderStaticPage(shell, data) {
  const meta = staticMeta(data)
  // Pages whose content is a list of facts carry their full text; the rest
  // carry the headline and opening paragraph.
  const content = staticContent(data.path, data.pages)
  const h1 = `<h1>${escapeHtml(data.page.h1)}</h1>`
  // /open keeps its own header (with its buttons and facts): the title goes
  // inside it, so the page has one header like the one React draws.
  const ownHeader = '<div class="open-hero-copy">'
  const body = chrome(content?.html.includes(ownHeader)
    ? `<div class="open-page">${content.html.replace(ownHeader, `${ownHeader}${h1}`)}</div>`
    : `<div class="bw info-page">
  <section class="ip-hero sky"><div class="ip-inner">
    ${h1}
    <p class="ip-lede">${escapeHtml(data.page.lede)}</p>${content?.updated ? `
    <p class="ip-updated">${escapeHtml(content.updated)}</p>` : ''}
  </div></section>
${content ? content.html : ''}
</div>`)
  return injectIntoShell(shell, {
    ...meta,
    ogType: 'website',
    ogImage: data.page.image ? `${SITE}${data.page.image}` : null,
    robots: 'index, follow',
    jsonLd: [{
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: meta.title,
      description: meta.description,
      url: meta.canonical,
      isPartOf: { '@id': `${SITE}/#website` },
      ...(content?.dateModified ? { dateModified: content.dateModified } : {}),
    }, ...(content ? content.jsonLd : [])],
    body,
  })
}

export function staticMarkdown(data) {
  const content = staticContent(data.path, data.pages)
  return [
    `# ${data.page.h1}`,
    '',
    data.page.lede,
    '',
    ...(content?.updated ? [content.updated, ''] : []),
    `- Canonical: ${SITE}${data.path}`,
    '',
    ...(content
      ? [...content.markdown, '', `Record URL patterns, API and MCP: ${SITE}/llms.txt`]
      : [`The full page needs JavaScript. Record URL patterns, API and MCP: ${SITE}/llms.txt`]),
  ].join('\n') + '\n'
}
