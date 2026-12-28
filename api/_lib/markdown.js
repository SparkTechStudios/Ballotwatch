// Compact Markdown views of the same records, for agents that ask with
// `Accept: text/markdown`. About a tenth of the tokens of the HTML page.

import { rollCallPath } from './rollCallResult.js'
import { billPath, billLabel, SPONSORS_SINCE } from './pages.js'
import { congressOrdinal as ord } from './billCard.js'
import { membersMarkdown } from './renderMembers.js'
import { memberTallySentence, memberFaq } from './renderPage.js'
import { SITE_ORIGIN as SITE } from './site.js'
import { explanationSourceLine } from '../../shared/billExplainer.js'
import { recordHeadline, recordPath, recordSeatTitle, seatPlace, speakerVotes, speakerVotesPart } from '../../shared/memberRecord.js'
import { memberPath } from '../../shared/memberSlug.js'
import { serviceSentence } from '../../shared/memberService.js'
import { candidateLine, candidateOf } from '../../shared/namedBallot.js'
import { partyAgreement } from '../../shared/latestMemberStats.js'
import { caucusIncluded, votesComparedWith } from '../../shared/caucus.js'
import { absentLine, resultBasis, resultMarkdown, RESULT_SOURCES, tieLine, UNNAMED_BALLOT } from '../../shared/voteWords.js'

function cell(s) {
  return String(s ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
}

// The official word (Yea, Nay), or who the member named for Speaker.
const markdownVote = (v) => candidateOf(v) || v.position

// "Senator, OH", "Former Senator, SC", "Senate, OH" while nobody can say.
const seatEntry = (m) => `${recordSeatTitle(m) || (m.chamber === 'senate' ? 'Senate' : 'House')}, ${seatPlace(m)}`

export function memberMarkdown(m) {
  const served = serviceSentence(m.service)
  const lines = [
    `# ${m.name}`,
    '',
    `- Seat: ${seatEntry(m)}`,
    ...(served ? [`- ${served}`] : []),
    `- Party: ${m.party}`,
    `- Bioguide ID: ${m.id}`,
    `- Canonical: ${SITE}${memberPath(m.id, m.name)}`,
    `- Sources: ${m.congress_gov_url} · ${m.source_url}`,
    `- Recorded votes: ${m.voteCount}`,
  ]
  if (m.stats) lines.push(`- ${ord(m.stats.congress)} Congress: ${m.stats.total_votes} votes, ${m.stats.yea_count} yea, ${m.stats.nay_count} nay, ${m.stats.not_voting_count} not voting${speakerVotesPart(speakerVotes(m.stats))}${partyAgreement(m.stats, m) === null ? '' : `, ${partyAgreement(m.stats, m)}% of yes and no votes with most ${votesComparedWith(m.id, m.party)}${caucusIncluded(m.id, m.party)}`}`)
  if (m.updatedAt) lines.push(`- Data updated: ${m.updatedAt}`)
  const tally = memberTallySentence(m)
  if (tally) lines.push('', tally)
  if (m.terms.length) {
    lines.push('', '## Terms', '')
    for (const t of m.terms) lines.push(`- ${[`${ord(t.congress)} Congress`, t.chamber, seatPlace(t), t.span].filter(Boolean).join(', ')}`)
  }
  lines.push('', `## Latest ${m.votes.length} votes`, '', '| Date | Roll call | Question | Bill | Vote | Source |', '|---|---|---|---|---|---|')
  for (const v of m.votes) {
    const vp = rollCallPath(v.roll_call_id)
    lines.push(`| ${cell(v.voted_at)} | ${vp ? `[${cell(v.roll_call_id)}](${SITE}${vp})` : cell(v.roll_call_id)} | ${cell(v.question)} | ${v.bill ? `[${cell(billLabel(v.bill.id))}](${SITE}${billPath(v.bill.id)})${v.bill.title ? ` ${cell(v.bill.title)}` : ''}` : ''} | ${cell(markdownVote(v))} | ${v.source_url ? `[record](${v.source_url})` : ''} |`)
  }
  for (const [title, list] of [['Bills sponsored', m.bills?.sponsored], ['Bills cosponsored', m.bills?.cosponsored]]) {
    if (!list?.items?.length) continue
    lines.push('', `## ${title} since ${SPONSORS_SINCE} (${list.total}, most recent ${list.items.length} shown)`, '')
    for (const b of list.items) lines.push(`- [${b.label}](${SITE}${b.path}) ${cell(b.title)}${b.introduced_at ? `, introduced ${String(b.introduced_at).slice(0, 10)}` : ''}${b.source_url ? ` ([Congress.gov](${b.source_url}))` : ''}`)
  }
  const faq = memberFaq(m)
  if (faq.length) {
    lines.push('', '## Questions', '')
    for (const { q, a } of faq) lines.push(`### ${q}`, '', a, '')
  }
  lines.push('', `Full record and API: ${SITE}/llms.txt`)
  return lines.join('\n') + '\n'
}

// Same facts as the record card, same template for every member.
export function recordMarkdown(r) {
  const lines = [
    `# ${recordHeadline(r)}`,
    '',
    `- Seat: ${seatEntry(r)}`,
    `- Party: ${r.party}`,
    `- Bioguide ID: ${r.id}`,
  ]
  if (r.serviceLine) lines.push(`- ${r.serviceLine}`)
  if (r.stats) lines.push(`- ${ord(r.stats.congress)} Congress: ${r.stats.total} roll calls, ${r.stats.cast} votes cast (${r.stats.yea} yea, ${r.stats.nay} nay, ${r.stats.present} present${speakerVotesPart(r.stats.named)}), ${r.stats.notVoting} not voting (${r.stats.notVotingPct}%)`)
  else lines.push('- Vote totals for the current Congress: not available yet')
  lines.push(`- Canonical: ${SITE}${recordPath(r.id, r.name)}`, `- Full record: ${SITE}${memberPath(r.id, r.name)}`)
  lines.push(`- Sources: ${r.sources.congressGov} · ${r.sources.bioguide} · ${r.sources.chamberVotes}`)
  if (r.updatedAt) lines.push(`- Data recorded through: ${r.updatedAt}`)
  const n = r.recentVotes.length
  lines.push('', r.voteCount ? `## ${n} most recent recorded vote${n === 1 ? '' : 's'}` : '## Recorded votes', '')
  if (!r.voteCount) lines.push('No recorded votes yet.')
  else {
    if (r.thin) lines.push(`${r.voteCount} recorded vote${r.voteCount === 1 ? '' : 's'} so far; all are shown.`, '')
    lines.push('| Date | Roll call | Question | Bill | Vote | Result | Source |', '|---|---|---|---|---|---|---|')
    for (const v of r.recentVotes) {
      lines.push(`| ${cell(v.voted_at)} | ${v.path ? `[${cell(v.roll_call_id)}](${SITE}${v.path})` : cell(v.roll_call_id)} | ${cell(v.question)} | ${v.bill ? `[${cell(v.bill.label)}](${SITE}${v.bill.path})${v.bill.title ? ` ${cell(v.bill.title)}` : ''}` : ''} | ${cell(markdownVote(v))} | ${cell(v.result)} | ${v.source_url ? `[record](${v.source_url})` : ''} |`)
    }
  }
  lines.push('', 'Every member gets this same template. The votes are the most recent on record, not a selection. ' + RESULT_SOURCES, '', `Full record and API: ${SITE}/llms.txt`)
  return lines.join('\n') + '\n'
}

export function rollCallMarkdown(rc) {
  const lines = [
    `# ${rc.chamber} roll call ${rc.roll}, ${ord(rc.congress)} Congress, session ${rc.session}`,
    '',
    `- Question: ${rc.question || ''}`,
  ]
  if (rc.description) lines.push(`- Description: ${rc.description}`)
  if (rc.bill) lines.push(`- Bill: [${billLabel(rc.bill.id)}](${SITE}${billPath(rc.bill.id)})${rc.bill.title ? ` ${rc.bill.title}` : ''}${rc.bill.source_url ? ` (${rc.bill.source_url})` : ''}`)
  if (rc.voted_at) lines.push(`- Date: ${rc.voted_at}`)
  if (rc.tally) lines.push(`- Tally: ${rc.tally.yea} yea, ${rc.tally.nay} nay${rc.tally.present ? `, ${rc.tally.present} present` : ''}${rc.tally.notVoting ? `, ${rc.tally.notVoting} not voting` : ''}`)
  if (rc.ballot) {
    lines.push(rc.ballot.recorded ? `- Votes by name: ${candidateLine(rc.ballot.candidates)}` : `- Votes by name: ${UNNAMED_BALLOT}`)
    if (rc.ballot.recorded && absentLine(rc.ballot)) lines.push(`- No name given: ${absentLine(rc.ballot)}`)
  }
  if (rc.party && !rc.ballot) lines.push(`- By party: D ${rc.party.dem.yea}-${rc.party.dem.nay}, R ${rc.party.rep.yea}-${rc.party.rep.nay}, I ${rc.party.ind.yea}-${rc.party.ind.nay}`)
  if (rc.result) lines.push(`- Result (${resultBasis(rc)}): ${rc.result}${tieLine(rc) ? `. ${tieLine(rc)}` : ''}`)
  lines.push(`- Canonical: ${SITE}${rollCallPath(rc.id)}`)
  if (rc.source_url) lines.push(`- Official record: ${rc.source_url}`)
  if (rc.updatedAt) lines.push(`- Data updated: ${rc.updatedAt}`)
  if (rc.votes.length) {
    lines.push('', `## Every member (${rc.votes.length})`, '', '| Member | Seat | Vote |', '|---|---|---|')
    for (const v of rc.votes) lines.push(`| [${cell(v.member.name)}](${SITE}${memberPath(v.member.id, v.member.name)}) | ${cell(v.member.party)} ${cell(v.member.state)}${v.member.district ? `-${cell(v.member.district)}` : ''} | ${cell(markdownVote(v))} |`)
  }
  lines.push('', `Full record and API: ${SITE}/llms.txt`)
  return lines.join('\n') + '\n'
}

export function billMarkdown(b) {
  const lines = [
    `# ${b.label}: ${b.title}`,
    '',
    `- Congress: ${ord(b.congress)}`,
    `- Bill ID: ${b.id}`,
  ]
  if (b.sponsor) lines.push(`- Sponsor: [${b.sponsor.name}](${SITE}${memberPath(b.sponsor.id, b.sponsor.name)})${b.sponsor.party ? ` (${b.sponsor.party}-${b.sponsor.state || ''})` : ''}`)
  if (b.introduced_at) lines.push(`- Introduced: ${b.introduced_at}`)
  if (b.policy_area) lines.push(`- Policy area: ${b.policy_area}`)
  if (b.legislative_stage) lines.push(`- Stage: ${b.legislative_stage}`)
  lines.push(`- Canonical: ${SITE}${billPath(b.id)}`)
  if (b.source_url) lines.push(`- Source: ${b.source_url}`)
  if (b.updatedAt) lines.push(`- Data updated: ${b.updatedAt}`)
  if (b.explanation) {
    const e = b.explanation
    lines.push('', '## In plain English', '', `_${explanationSourceLine(e.source)}${e.source?.url ? ` Text: ${e.source.url}` : ''}_`, '', e.summary)
    for (const p of e.paragraphs || []) lines.push('', p)
    if (e.keyPoints?.length) lines.push('', ...e.keyPoints.map((k) => `- ${k}`))
  }
  if (b.crs_summary) lines.push('', '## Official CRS summary', '', b.crs_summary.trim())
  lines.push('', '## Recorded votes', '')
  if (!b.rollCalls.length) lines.push('No recorded floor vote yet.')
  else {
    lines.push('| Date | Chamber | Question | Tally | Result | Page |', '|---|---|---|---|---|---|')
    for (const r of b.rollCalls) lines.push(`| ${cell(r.voted_at)} | ${cell(r.chamber)} | ${cell(r.question)} | ${r.tally ? `${r.tally.yea}-${r.tally.nay}` : ''} | ${cell(resultMarkdown(r))} | ${SITE}${rollCallPath(r.id)} |`)
  }
  lines.push('', `Full record and API: ${SITE}/llms.txt`)
  return lines.join('\n') + '\n'
}

export function renderMarkdown(data) {
  if (data.kind === 'members') return membersMarkdown(data)
  if (data.kind === 'member') return memberMarkdown(data)
  if (data.kind === 'record') return recordMarkdown(data)
  if (data.kind === 'vote') return rollCallMarkdown(data)
  return billMarkdown(data)
}
