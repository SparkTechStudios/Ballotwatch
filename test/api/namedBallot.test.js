// Value: protects=the election of the Speaker on every server surface: page, Markdown, API and MCP tools, before and after the repair;
//   fails_when=a member who named somebody is said not to have voted, a name is missing where the vote is shown, a database without the new column breaks a page,
//   or a failed lookup turns into a claim; why_new=votes by name are new; seam=a stand-in database client
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'
import { makeRoster } from '../fixtures/roster.js'
import { shell } from '../fixtures/pages.js'
import { ELECTED, MISSING_COLUMN, NO_MAJORITY, OFFICIAL_WORD, QUESTION, UNREPAIRED, withoutColumn } from '../fixtures/speaker.js'

const db = makeSupabaseMock()
const mocks = vi.hoisted(() => ({ getRoster: vi.fn() }))
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))
vi.mock('../../api/_lib/roster.js', async (original) => ({ ...(await original()), getRoster: mocks.getRoster }))

import { getHomeVotes, getMemberPage, getRecordPage, getRollCallPage } from '../../api/_lib/pages.js'
import { renderPage } from '../../api/_lib/renderPage.js'
import { renderMarkdown } from '../../api/_lib/markdown.js'
import { homeMarkdown, recentVotesHtml, renderHomePage } from '../../api/_lib/renderHome.js'
import { renderThisWeekBody, renderThisWeekPage, thisWeekMarkdown } from '../../api/_lib/renderInfo.js'
import { resultKind } from '../../api/_lib/rollCallResult.js'
import { compareMembers, currentCongress, fetchDocument, getMember, getMemberRecord, getMemberVotes, getRecentVotes, getRollCall } from '../../api/_lib/mcpTools.js'
import rollCallHandler from '../../api/v1/votes/[rollCallId].js'
import memberVotesHandler from '../../api/v1/members/[bioguideId]/votes.js'
import listHandler from '../../api/v1/votes.js'
import memberStatsHandler from '../../api/v1/members/[bioguideId]/stats.js'
import statsHandler from '../../api/v1/stats.js'
import { UNNAMED_NOTE } from '../../shared/namedBallot.js'
import { _resetMemory } from '../../api/_lib/rateLimit.js'
import { _resetEtlMetaCache } from '../../api/_lib/etlMeta.js'

const C = currentCongress()
const ID = 'house-119-1-2'
const MEMBER = { id: 'T100001', name: 'Ann Able', chamber: 'house', state: 'TX', district: '1', party: 'Republican', photo_url: null }
const STATS = { congress: 119, total_votes: 581, yea_count: 466, nay_count: 113, present_count: 1, not_voting_count: 0, party_loyalty_pct: 98 }

function seedBallot(rows, word = OFFICIAL_WORD) {
  db.responses.roll_calls = { data: { id: ID, bill_id: null, question: QUESTION, description: null, voted_at: '2025-01-03', official_result: word } }
  // What the daily update writes for a vote with no yea or nay.
  db.responses.roll_call_stats = { data: { dem_yea: 0, dem_nay: 0, rep_yea: 0, rep_nay: 0, ind_yea: 0, ind_nay: 0 } }
  db.responses.votes = typeof rows === 'function' ? rows : { data: rows }
}
function seedMember(row) {
  db.responses.politicians = { data: MEMBER }
  db.responses.member_congress_terms = { data: [{ congress: 119, chamber: 'house', state: 'TX', district: '1', party: 'R', term_start: '2025-01-03', term_end: null }] }
  db.responses.member_stats = { data: STATS }
  db.responses.roll_calls = { data: [{ id: ID, question: QUESTION, description: null, bill_id: null, bills: null }] }
  db.responses.roll_call_stats = { data: [] }
  db.responses.bills = { data: [], count: 0 }
  db.responses.bill_cosponsors = { data: [], count: 0 }
  db.responses.votes = typeof row === 'function' ? row : { data: [row], count: 1 }
}
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
// Everybody a text says was elected.
const winners = (words) => [...new Set(words.match(/(No one|[A-Z][\w.]+(?: \([A-Z]{2}\))?) elected/g))]
const call = async (handler, url) => {
  const out = { statusCode: 0, body: '', setHeader() {}, end(b) { this.body = b || '' } }
  await handler({ method: 'GET', url, headers: { 'x-real-ip': '203.0.113.9' } }, out)
  return { status: out.statusCode, ...JSON.parse(out.body) }
}

beforeEach(() => {
  db.reset(); _resetMemory(); _resetEtlMetaCache()
  mocks.getRoster.mockResolvedValue(makeRoster([{ ...MEMBER }], C))
})

describe('the vote page', () => {
  it('gives the count per person, who was elected, and each member\'s answer', async () => {
    seedBallot(ELECTED)
    const page = await getRollCallPage(ID)
    expect(page).toMatchObject({
      tally: null, result: 'Johnson (LA) elected', resultKind: 'passed', indexable: true,
      ballot: { recorded: true, present: 1, notVoting: 1, candidates: [{ candidate: 'Johnson (LA)', votes: 4 }, { candidate: 'Jeffries', votes: 2 }, { candidate: 'Emmer', votes: 1 }] },
    })
    const html = renderPage(shell, page)
    const words = text(html)
    expect(words).toContain('4 Johnson (LA) 3 Republicans, 1 independent')
    expect(words).toContain('2 Jeffries 2 Democrats')
    expect(words).toContain('Emmer 1 1 answered present, 1 did not vote Johnson (LA) elected')
    expect(words).toContain('All Johnson (LA) Jeffries Emmer Present Not voting')
    expect(html).toContain('<meta name="description" content="House vote 2, session 1 of the 119th Congress, January 3, 2025. Election of the Speaker. Johnson (LA) elected: Johnson (LA) 4, Jeffries 2, Emmer 1.')
    expect(html).toContain('index, follow')
    // No yes, no no, and no bar between two sides.
    expect(html).not.toMatch(/rc-tally-bar|rc-yea|rc-nay|>Yes<|>No</)

    const md = renderMarkdown(page)
    expect(md).toContain('- Votes by name: Johnson (LA) 4, Jeffries 2, Emmer 1')
    expect(md).toContain('- Result (counted from the votes by name): Johnson (LA) elected')
    expect(md).toMatch(/\| \[Member 1\]\([^)]*\) \| Republican TX-1 \| Johnson \(LA\) \|/)
    expect(md).not.toMatch(/- Tally:|- By party:/)
  })

  it('says no one was elected, and why, when the leader has less than half', async () => {
    seedBallot(NO_MAJORITY)
    const page = await getRollCallPage(ID)
    expect([page.result, page.resultKind]).toEqual(['No one elected', 'failed'])
    expect(text(renderPage(shell, page))).toContain('No one elected A Speaker needs more than half of the votes cast for a person by name.')
  })

  // Whatever the official word is, the votes by name decide, and the page says that we counted them.
  it.each([
    [OFFICIAL_WORD, ELECTED, 'Johnson (LA) elected'],
    [OFFICIAL_WORD, NO_MAJORITY, 'No one elected'],
    [null, ELECTED, 'Johnson (LA) elected'],
    ['Jeffries', ELECTED, 'Johnson (LA) elected'],
    ['Jeffries', NO_MAJORITY, 'No one elected'],
    ['Passed', NO_MAJORITY, 'No one elected'],
  ])('counts one result from the votes, with the official word %j', async (word, rows, result) => {
    seedBallot(rows, word)
    const page = await getRollCallPage(ID)
    expect(page).toMatchObject({ result, resultOfficial: false })
    const words = text(renderPage(shell, page))
    expect(words).toContain('and the Senate. We counted the result from the votes by name. Methodology')
    expect(winners(words)).toEqual([result])
    const md = renderMarkdown(page)
    expect(md).toContain(`- Result (counted from the votes by name): ${result}`)
    expect(winners(md)).toEqual([result])
  })

  it.each([
    ['before the repair', UNREPAIRED],
    ['before the migration', withoutColumn(UNREPAIRED)],
  ])('%s, never says the members did not vote, and links the official record', async (_when, rows) => {
    seedBallot(rows)
    const page = await getRollCallPage(ID)
    expect(page).toMatchObject({ tally: null, result: null, resultOfficial: false, indexable: false, ballot: { recorded: false } })
    expect(page.votes).toHaveLength(9)
    expect(page.votes.every((v) => v.position === null)).toBe(true)
    const html = renderPage(shell, page)
    expect(text(html)).toContain('Members voted for a person by name. Those names are not in our record yet.')
    expect(html).toContain('<a href="https://clerk.house.gov/Votes/20252" target="_blank" rel="noopener noreferrer">The official record lists who each member named.</a>')
    expect(html + renderMarkdown(page)).not.toMatch(/not voting|did not vote|elected/i)
    // The foot explains no result, because there is none.
    expect(text(html)).toContain('and the Senate. Methodology')
  })

  it('still loads an ordinary vote from a table without the column', async () => {
    seedBallot(withoutColumn(ELECTED.map((r, i) => ({ ...r, position: i < 6 ? 'Yea' : 'Nay' }))))
    db.responses.roll_calls.data.question = 'On Passage'
    const page = await getRollCallPage(ID)
    expect(page.tally).toEqual({ yea: 6, nay: 3, present: 0, notVoting: 0 })
    expect(page).not.toHaveProperty('ballot')
    expect(page.votes[0]).not.toHaveProperty('candidate')
  })

  it('reads "elected" as won and "No one elected" as lost', () => {
    expect(['Johnson (LA) elected', 'No one elected', 'Rejected', 'Passed'].map(resultKind)).toEqual(['passed', 'failed', 'failed', 'passed'])
  })
})

describe('one member', () => {
  const named = { roll_call_id: ID, position: 'Candidate', candidate: 'Johnson (LA)', voted_at: '2025-01-03', source_url: null, bill_id: null, bills: null }
  const stale = { ...named, position: 'Not Voting', candidate: null }

  it('shows the name on the member page and the record card, and totals that add up', async () => {
    seedMember(named)
    const page = await getMemberPage(MEMBER.id)
    expect(page.votes[0]).toMatchObject({ position: 'Candidate', candidate: 'Johnson (LA)' })
    const html = text(renderPage(shell, page))
    expect(html).toContain('Johnson (LA) 2025-01-03')
    expect(html).toContain('581 recorded roll-call votes in the 119th Congress: 466 yes, 113 no, 1 present, 0 not voting, 1 for a Speaker candidate.')
    expect(renderMarkdown(page)).toContain('| Johnson (LA) |')
    expect(renderMarkdown(page)).toContain('466 yea, 113 nay, 0 not voting, 1 for a Speaker candidate, 98% of yes and no votes with most Republicans')

    const record = await getRecordPage(MEMBER.id)
    expect(record.stats).toMatchObject({ total: 581, cast: 581, named: 1, notVoting: 0 })
    expect(record.recentVotes[0]).toMatchObject({ position: 'Candidate', candidate: 'Johnson (LA)', tally: null, result: 'Johnson (LA) elected', resultKind: 'passed' })
    expect(text(renderPage(shell, record))).toMatch(/Times they voted 581 .*Election of the Speaker .*Johnson \(LA\) elected/)
    expect(renderMarkdown(record)).toContain('581 votes cast (466 yea, 113 nay, 1 present, 1 for a Speaker candidate), 0 not voting')
  })

  // On January 3 every member has a vote by name and nothing else, and the stored figure is 0.
  it('says nothing about agreeing with a party before the first yes or no', async () => {
    seedMember(named)
    const pages = async () => { const page = await getMemberPage(MEMBER.id); return [text(renderPage(shell, page)), renderMarkdown(page)] }
    const api = async () => { db.responses.member_stats = { data: [STATS_NOW] }; return (await call(memberStatsHandler, `/api/v1/members/${MEMBER.id}/stats`)).data.stats[0].party_loyalty_pct }
    let STATS_NOW = { ...STATS, total_votes: 1, yea_count: 0, nay_count: 0, present_count: 0, party_loyalty_pct: 0 }
    db.responses.member_stats = { data: STATS_NOW }
    for (const out of await pages()) {
      expect(out).toContain('1 for a Speaker candidate')
      expect(out).not.toMatch(/with (party|most)/i)
    }
    expect(await api()).toBeNull()
    db.responses.member_stats = { data: STATS_NOW }
    expect((await getMember({ bioguide_id: MEMBER.id })).stats.party_loyalty_pct).toBeNull()

    // A real 0 is a figure: one vote, against the party.
    STATS_NOW = { ...STATS_NOW, total_votes: 2, nay_count: 1 }
    db.responses.member_stats = { data: STATS_NOW }
    const [html, markdown] = await pages()
    expect(html).toContain('With most Republicans 0% of yes and no votes')
    expect(markdown).toContain('0% of yes and no votes with most Republicans')
    expect(await api()).toBe(0)
  })

  // The stored figure of an independent without a caucus is 100: they agree with themselves (Kevin Kiley, December 27, 2026).
  it('compares an independent with nobody, unless they caucus with a party', async () => {
    seedMember(named)
    const everywhere = async (person) => {
      db.responses.politicians = { data: person }
      mocks.getRoster.mockResolvedValue(makeRoster([person], C))
      const page = await getMemberPage(person.id)
      const out = { html: text(renderPage(shell, page)), markdown: renderMarkdown(page), mcp: (await getMember({ bioguide_id: person.id })).stats.party_loyalty_pct }
      db.responses.member_stats = { data: [STATS] }
      out.api = (await call(memberStatsHandler, `/api/v1/members/${person.id}/stats`)).data.stats[0].party_loyalty_pct
      db.responses.member_stats = { data: STATS }
      return out
    }
    const alone = await everywhere({ ...MEMBER, party: 'Independent' })
    expect([alone.mcp, alone.api]).toEqual([null, null])
    expect(alone.html + alone.markdown).not.toMatch(/with (party|most)|98%/i)

    const sanders = await everywhere({ ...MEMBER, id: 'S000033', name: 'Bernard Sanders', party: 'Independent' })
    expect([sanders.mcp, sanders.api]).toEqual([98, 98])
    expect(sanders.html).toContain('With most Democrats 98% of yes and no votes (independents who caucus with them included)')
    expect(sanders.markdown).toContain('98% of yes and no votes with most Democrats (independents who caucus with them included)')
  })

  it('leaves them out of the ranking, which is as long as it was asked for', async () => {
    const row = (politician_id, party, party_loyalty_pct) => ({ politician_id, party_loyalty_pct, politicians: { party } })
    const rows = [row('K000401', 'Independent', 100), row('S000033', 'Independent', 99), row('A000001', 'Republican', 98), row('A000002', 'Democratic', 97)]
    db.responses.member_stats = (c) => ({ data: rows.slice(0, c.ops.find(([name]) => name === 'limit')[1]) })
    const { data } = await call(statsHandler, '/api/v1/stats?type=party_loyalty&limit=2')
    expect(data.rankings.map((each) => each.politician_id)).toEqual(['S000033', 'A000001'])
  })

  it('says "Not recorded" while the ballot has no names, and "Not voting" once it has', async () => {
    seedMember(stale)
    expect((await getMemberPage(MEMBER.id)).votes[0].position).toBeNull()
    expect(text(renderPage(shell, await getMemberPage(MEMBER.id)))).toContain('Not recorded 2025-01-03')
    const unrepaired = await getRecordPage(MEMBER.id)
    expect(unrepaired.recentVotes[0].result).toBeNull()
    expect(text(renderPage(shell, unrepaired))).toContain('Not recorded')

    // The ballot has names now, and this member is still "Not Voting": absent.
    db.responses.votes = (c) => (c.ops.some((o) => o[0] === 'in' && o[1] === 'position') ? { data: [{ politician_id: 'A000009', position: 'Candidate' }, { politician_id: MEMBER.id, position: 'Not Voting' }] } : { data: [{ ...stale, politician_id: MEMBER.id }], count: 1 })
    expect((await getMemberPage(MEMBER.id)).votes[0].position).toBe('Not Voting')
    expect((await getRecordPage(MEMBER.id)).recentVotes[0].position).toBe('Not Voting')
  })
})

describe('the home page and This Week', () => {
  const seedLatest = (rows) => {
    seedBallot(rows)
    db.responses.roll_calls = { data: [db.responses.roll_calls.data] }
    db.responses.roll_call_stats = { data: [] }
  }

  it.each([
    [ELECTED, 'Johnson (LA) 4, Jeffries 2, Emmer 1', { result: 'Johnson (LA) elected', resultKind: 'passed', resultOfficial: false }],
    [NO_MAJORITY, 'Jeffries 3, McCarthy 2, Biggs 1', { result: 'No one elected', resultKind: 'failed', resultOfficial: false }],
  ])('list the ballot with its count and who was elected, never as yes and no', async (rows, count, outcome) => {
    seedLatest(rows)
    const votes = await getHomeVotes()
    expect(votes.recent).toEqual([expect.objectContaining({ tally: null, ...outcome })])
    expect(votes.latest).toBe(outcome.resultKind === 'passed' ? votes.recent[0] : null)
    expect(text(recentVotesHtml(votes.recent))).toContain(`House roll call 2: Election of the Speaker · January 3, 2025 · ${count} · ${outcome.result}`)

    const thisWeek = { schedule: { weeks: [] }, votes, updatedAt: null }
    const html = text(renderThisWeekBody(thisWeek))
    expect(html).toContain(`Election of the Speaker House roll call 2 · January 3, 2025 · ${count} · ${outcome.result}`)
    const row = `| 2025-01-03 | [House 2](https://www.ballotwatch.io/vote/119/house/1/2) | Election of the Speaker |  | ${count} | ${outcome.result} |`
    const markdown = [thisWeekMarkdown(thisWeek), homeMarkdown({ votes, updatedAt: null })]
    for (const md of markdown) expect(md).toContain(row)
    for (const page of [html, ...markdown]) {
      expect(winners(page)).toEqual([outcome.result])
      expect(page).not.toMatch(/\d+ (yes|yea), \d+ (no|nay)|\| \d+-\d+ \|/)
    }
  })

  // On January 3 the newest yes and no is weeks old: an older vote is not "the latest".
  it('open with the newest vote, by name or by yes and no', async () => {
    const seedTwo = (rows, passageAt) => {
      seedLatest(rows)
      db.responses.roll_calls.data.push({ id: 'house-119-1-9', bill_id: null, question: 'On Passage', description: null, voted_at: passageAt, official_result: 'Passed' })
      db.responses.roll_calls.data.sort((a, b) => b.voted_at.localeCompare(a.voted_at))
      db.responses.roll_call_stats = { data: [{ roll_call_id: 'house-119-1-9', rep_yea: 215, dem_nay: 210 }] }
    }
    const pages = async () => {
      const votes = await getHomeVotes()
      const data = { votes, schedule: { weeks: [] }, updatedAt: null }
      return { latest: votes.latest, html: text(renderHomePage(shell, data)).match(/The Latest Recorded Vote .*?How each member voted/)[0], md: homeMarkdown(data).match(/## Latest recorded vote[\s\S]*?\n\n## /)[0] }
    }
    seedTwo(ELECTED, '2024-12-20')
    let home = await pages()
    expect(home.latest).toMatchObject({ id: ID, tally: null, result: 'Johnson (LA) elected' })
    for (const out of [home.html, home.md]) {
      expect(out).toContain('Johnson (LA) 4, Jeffries 2, Emmer 1')
      expect(out).toContain('Johnson (LA) elected')
      expect(out).not.toMatch(/On Passage|\d+ (yes|yea)/)
    }
    // Nobody is said to have broken with their party on a vote by name.
    expect(home.latest).not.toHaveProperty('partyBreaks')

    // A newer yes and no leads again.
    seedTwo(ELECTED, '2025-01-07')
    home = await pages()
    expect(home.latest).toMatchObject({ id: 'house-119-1-9', tally: { yea: 215, nay: 210 } })
    expect(home.md).toContain('- Tally: 215 yea, 210 nay')
    expect(home.md).not.toContain('Votes by name')
  })

  // An import saves the roll call first and its votes after it.
  it('have no latest vote while the names of the newest election are not in', async () => {
    const calls = [3, 2].map((roll) => ({ id: `house-119-1-${roll}`, bill_id: null, question: QUESTION, description: null, voted_at: '2025-01-03', official_result: OFFICIAL_WORD }))
    const passage = { ...calls[0], id: 'house-118-2-500', question: 'On Passage', voted_at: '2024-12-20', official_result: 'Passed' }
    for (const rows of [[], UNREPAIRED]) {
      seedLatest((c) => ({ data: c.ops.some(([op, k, v]) => op === 'eq' && k === 'roll_call_id' && v === 'house-119-1-3') ? rows.filter((r) => r.position === 'Candidate') : NO_MAJORITY }))
      db.responses.roll_calls = { data: [...calls, passage] }
      db.responses.roll_call_stats = { data: [{ roll_call_id: passage.id, rep_yea: 215, dem_nay: 210 }] }
      const votes = await getHomeVotes()
      expect(votes.latest).toBeNull()
      expect(votes.recent.map((r) => [r.roll, r.result])).toEqual([[3, null], [2, 'No one elected'], [500, 'Passed']])
      const data = { votes, schedule: { weeks: [] }, updatedAt: null }
      expect(renderHomePage(shell, data) + homeMarkdown(data)).not.toMatch(/Latest Recorded Vote/i)
    }
  })

  // The House votes again until it has a Speaker, so the ballot that decided it
  // may be missing here, its roll call too (an import that was cut off).
  it('have no latest vote after a ballot that elected nobody', async () => {
    seedLatest(NO_MAJORITY)
    const [ballot] = db.responses.roll_calls.data
    db.responses.roll_calls.data.push({ ...ballot, id: 'house-118-2-500', question: 'On Passage', voted_at: '2024-12-20', official_result: 'Passed' })
    db.responses.roll_call_stats = { data: [{ roll_call_id: 'house-118-2-500', rep_yea: 215, dem_nay: 210 }] }
    const votes = await getHomeVotes()
    expect(votes.latest).toBeNull()
    expect(votes.recent.map((r) => [r.roll, r.result])).toEqual([[2, 'No one elected'], [500, 'Passed']])
    const data = { votes, schedule: { weeks: [] }, updatedAt: null }
    for (const page of [renderHomePage(shell, data), homeMarkdown(data)]) {
      expect(page).not.toMatch(/Latest Recorded Vote/i)
      expect(text(page)).toContain('No one elected')
    }
  })

  // January 2023 had three ballots on its first day, and the database keeps the day only.
  it('take the last ballot of the day for the latest, whatever order the rows come in', async () => {
    const ballots = [2, 3, 10].map((roll) => ({ id: `house-119-1-${roll}`, bill_id: null, question: QUESTION, description: null, voted_at: '2025-01-03', official_result: OFFICIAL_WORD }))
    for (const order of [ballots, [...ballots].reverse(), [ballots[2], ballots[0], ballots[1]]]) {
      seedLatest((c) => ({ data: c.ops.some(([op, k, v]) => op === 'eq' && k === 'roll_call_id' && v === 'house-119-1-10') ? ELECTED : NO_MAJORITY }))
      db.responses.roll_calls = { data: order }
      const votes = await getHomeVotes()
      expect(votes.latest).toMatchObject({ id: 'house-119-1-10', result: 'Johnson (LA) elected' })
      expect(votes.recent.map((r) => [r.roll, r.result])).toEqual([[10, 'Johnson (LA) elected'], [3, 'No one elected'], [2, 'No one elected']])
    }
  })

  // A House that elected nobody on the first ballot and a Speaker on the second.
  it('never fall back to the ballot before when the last one cannot be read', async () => {
    const failing = (c) => (c.ops.some(([op, k, v]) => op === 'eq' && k === 'roll_call_id' && v === 'house-119-1-3') ? { data: null, error: { message: 'connection reset' } } : { data: NO_MAJORITY })
    seedLatest(failing)
    db.responses.roll_calls = { data: [2, 3].map((roll) => ({ id: `house-119-1-${roll}`, bill_id: null, question: QUESTION, description: null, voted_at: '2025-01-03', official_result: OFFICIAL_WORD })) }
    await expect(getHomeVotes()).rejects.toThrow('connection reset') // the page goes out without its votes, and is kept for a short time only
    expect(await getRecentVotes()).toEqual({ error: 'Vote lookup failed' })
  })

  it('look past votes without any count for the latest one', async () => {
    const call = (roll, question) => ({ id: `house-119-1-${roll}`, bill_id: null, question, description: null, voted_at: '2025-01-03', official_result: null })
    seedLatest(ELECTED)
    db.responses.roll_calls = { data: [...[9, 8, 7, 6, 5].map((n) => call(n, 'Call of the House')), call(3, 'On Passage'), call(4, QUESTION)] }
    db.responses.roll_call_stats = { data: [{ roll_call_id: 'house-119-1-3', rep_yea: 215, dem_nay: 210 }] }
    expect((await getHomeVotes()).latest).toMatchObject({ id: 'house-119-1-4', result: 'Johnson (LA) elected' })
  })

  it('say nothing about the result while no name is on record', async () => {
    for (const rows of [[], UNREPAIRED]) {
      seedLatest(rows)
      const votes = await getHomeVotes()
      expect(votes.recent[0]).toMatchObject({ tally: null, result: null, resultOfficial: false })
      expect(votes.recent[0]).not.toHaveProperty('candidates')
      expect(text(renderThisWeekBody({ schedule: { weeks: [] }, votes, updatedAt: null }))).toContain('Election of the Speaker House roll call 2 · January 3, 2025 ')
    }
  })

  it('leave the yes and no of a motion that only mentions the election alone', async () => {
    seedLatest([])
    Object.assign(db.responses.roll_calls.data[0], { question: 'On Motion to Table the Election of the Speaker', official_result: 'Failed' })
    db.responses.roll_call_stats = { data: [{ roll_call_id: ID, rep_yea: 210, dem_nay: 215 }] }
    expect((await getHomeVotes()).recent[0]).toMatchObject({ tally: { yea: 210, nay: 215 }, result: 'Motion rejected', resultOfficial: true })
  })
})

describe('the API', () => {
  it('adds candidate to every vote and the count to the summary', async () => {
    db.responses.votes = { data: ELECTED }
    const { status, data } = await call(rollCallHandler, `/api/v1/votes/${ID}`)
    expect(status).toBe(200)
    expect(data.summary).toEqual({ yea: 0, nay: 0, present: 1, not_voting: 1, total: 9, candidates: [{ candidate: 'Johnson (LA)', votes: 4 }, { candidate: 'Jeffries', votes: 2 }, { candidate: 'Emmer', votes: 1 }] })
    expect(data.votes.map((v) => [v.position, v.candidate]).slice(5)).toEqual([['Candidate', 'Jeffries'], ['Candidate', 'Johnson (LA)'], ['Present', null], ['Not Voting', null]])

    db.responses.votes = { data: [{ ...ELECTED[0], position: 'Yea', candidate: null }] }
    const plain = (await call(rollCallHandler, `/api/v1/votes/${ID}`)).data
    expect(plain.summary).not.toHaveProperty('candidates')
    expect(plain.votes[0]).toMatchObject({ position: 'Yea', candidate: null })
  })

  it('names the candidate in a member\'s votes and in the list of votes', async () => {
    db.responses.politicians = { data: { id: MEMBER.id } }
    db.responses.votes = { data: ELECTED.slice(0, 1), count: 1 }
    expect((await call(memberVotesHandler, `/api/v1/members/${MEMBER.id}/votes`)).data[0]).toMatchObject({ position: 'Candidate', candidate: 'Johnson (LA)' })

    // Production's view may not carry the name: it is read from the votes.
    db.responses.recent_votes_with_details = { data: [{ id: 1, position: 'Candidate', roll_call_id: ID, bill_id: null }, { id: 2, position: 'Yea', roll_call_id: ID, bill_id: null }], count: 2 }
    expect((await call(listHandler, '/api/v1/votes')).data.map((v) => v.candidate)).toEqual(['Johnson (LA)', null])
    expect(db.ops('votes', 'in').at(-1)).toEqual(['in', 'id', [1]])
    db.responses.recent_votes_with_details = { data: [{ id: 9, position: 'Candidate', candidate: 'Emmer', roll_call_id: ID }], count: 1 }
    expect((await call(listHandler, '/api/v1/votes')).data[0].candidate).toBe('Emmer')
  })

  it('answers from a table without the column', async () => {
    db.responses.votes = withoutColumn(UNREPAIRED)
    db.responses.roll_calls = tableOf([{ id: ID, question: QUESTION, bill_id: null, bills: null }])
    expect((await call(rollCallHandler, `/api/v1/votes/${ID}`)).data).toMatchObject({ summary: { not_voting: null, total: 9 }, votes: expect.arrayContaining([expect.objectContaining({ position: null, candidate: null })]) })
    db.responses.politicians = { data: { id: MEMBER.id } }
    expect((await call(memberVotesHandler, `/api/v1/members/${MEMBER.id}/votes`)).status).toBe(200)
  })
})

describe('the MCP tools', () => {
  const args = { congress: 119, chamber: 'house', session: 1, roll: 2 }

  it('get_roll_call gives the count, each name, and no yea or nay tally', async () => {
    seedBallot(ELECTED)
    const out = await getRollCall(args)
    expect(out).toMatchObject({
      tally: null, by_party: null, result_derived: 'Johnson (LA) elected', result_official: false, members_listed: 9, data_quality: 'ok',
      candidates: [{ candidate: 'Johnson (LA)', votes: 4 }, { candidate: 'Jeffries', votes: 2 }, { candidate: 'Emmer', votes: 1 }],
      note: 'Members voted for a candidate by name, so there is no yea or nay tally; candidates has the count. A Speaker needs more than half of the votes cast for a person by name.',
    })
    expect(out).not.toHaveProperty('result_note')
    expect(out).not.toHaveProperty('positions_recorded')
    expect(out.votes[0]).toMatchObject({ name: 'Member 1', position: 'Candidate', candidate: 'Johnson (LA)' })

    const compact = await getRollCall({ ...args, format: 'compact' })
    expect(Object.entries(compact.votes_by_candidate).map(([name, list]) => [name, list.length])).toEqual([['Johnson (LA)', 4], ['Jeffries', 2], ['Emmer', 1]])
    expect(compact.votes_by_candidate.Emmer).toEqual(['Member 4 (R-TX-4) T100004'])
    expect(Object.keys(compact.votes_by_position)).toEqual(['Present', 'Not Voting'])

    expect((await getRollCall({ ...args, position: 'Candidate' })).members_matched).toBe(7)
    expect((await getRollCall({ ...args, position: 'Not Voting' })).votes.map((v) => v.position)).toEqual(['Not Voting'])
  })

  it.each([[ELECTED, 'Johnson (LA) elected'], [NO_MAJORITY, 'No one elected']])('say who was elected, and that it is counted', async (rows, result) => {
    seedBallot(rows)
    expect(await getRollCall(args)).toMatchObject({ result_derived: result, result_official: false })
    const doc = await fetchDocument({ id: `vote:${ID}` })
    expect(doc.title).toBe(`House roll call 2, 2025-01-03: Election of the Speaker (${result})`)
    expect(doc.text).toContain(`- Result (counted from the votes by name): ${result}\n`)
    expect(winners(`${doc.title}\n${doc.text}`)).toEqual([result])
    expect(doc.metadata.result).toBe(result)
    db.responses.roll_calls = { data: [db.responses.roll_calls.data], count: 1 }
    db.responses.roll_call_stats = { data: [] }
    expect((await getRecentVotes()).votes[0]).toMatchObject({ tally: null, result_derived: result })
  })

  it('get_recent_votes lists the count; fetch prints it', async () => {
    seedBallot(ELECTED)
    db.responses.roll_calls = { data: [{ id: ID, question: QUESTION, voted_at: '2025-01-03' }], count: 1 }
    db.responses.roll_call_stats = { data: [] }
    expect((await getRecentVotes()).votes[0]).toMatchObject({ candidates: [{ candidate: 'Johnson (LA)', votes: 4 }, {}, {}], note: expect.stringContaining('candidates has the count') })

    seedBallot(ELECTED)
    const doc = await fetchDocument({ id: `vote:${ID}` })
    expect(doc.text).toContain('- Votes by name: Johnson (LA) 4, Jeffries 2, Emmer 1')
    expect(doc.text).toContain('**Emmer (1):** Member 4 (R-TX-4)')
  })

  it('names the candidate in a member\'s votes, and withholds a vote that has no name yet', async () => {
    const row = { roll_call_id: ID, voted_at: '2025-01-03', source_url: null, bill_id: null, bills: null }
    seedMember({ ...row, position: 'Candidate', candidate: 'Johnson (LA)' })
    const expected = { position: 'Candidate', candidate: 'Johnson (LA)' }
    expect((await getMember({ bioguide_id: MEMBER.id })).latest_votes[0]).toMatchObject(expected)
    expect((await getMemberRecord({ bioguide_id: MEMBER.id })).recent_votes[0]).toMatchObject(expected)
    expect((await getMemberVotes({ bioguide_id: MEMBER.id, position: 'Candidate' })).votes[0]).toMatchObject(expected)
    expect(db.ops('votes', 'in')).toContainEqual(['in', 'position', ['Candidate']])
    expect((await fetchDocument({ id: `member:${MEMBER.id}` })).text).not.toContain(UNNAMED_NOTE)

    seedMember({ ...row, position: 'Not Voting' })
    for (const vote of [
      (await getMember({ bioguide_id: MEMBER.id })).latest_votes[0],
      (await getMemberRecord({ bioguide_id: MEMBER.id })).recent_votes[0],
      (await getMemberVotes({ bioguide_id: MEMBER.id })).votes[0],
    ]) expect(vote).toMatchObject({ position: null, position_note: UNNAMED_NOTE })
  })

  it('compare_members leaves votes by name out of the count', async () => {
    db.responses.politicians = { data: [MEMBER, { ...MEMBER, id: 'T100002', name: 'Bob Baker' }] }
    db.responses.votes = { data: [{ roll_call_id: ID, position: 'Candidate', voted_at: '2025-01-03' }, { roll_call_id: 'house-119-1-9', position: 'Yea', voted_at: '2025-01-09' }] }
    expect(await compareMembers({ bioguide_id_a: MEMBER.id, bioguide_id_b: 'T100002' })).toMatchObject({ roll_calls_both_listed: 2, both_voted_yea_or_nay: 1, voted_the_same: 1 })
  })
})

// One House, small enough to check by hand. Ann and Bob named somebody on
// January 3. Ann really missed roll call 4, and only that one.
describe('until the names are in', () => {
  const people = { [MEMBER.id]: MEMBER, T100002: { ...MEMBER, id: 'T100002', name: 'Bob Baker', district: '2' } }
  const vote = (id, politician_id, roll, position, candidate = null) => ({
    id, politician_id, roll_call_id: `house-119-1-${roll}`, position, candidate, voted_at: `2025-01-0${roll + 1}`, source_url: `https://clerk.house.gov/Votes/2025${roll}`,
    bill_id: null, bills: null, bill_title: null, politicians: people[politician_id],
  })
  const votes = (named) => [
    vote(1, 'T100001', 2, ...(named ? ['Candidate', 'Johnson (LA)'] : ['Not Voting'])), vote(2, 'T100002', 2, ...(named ? ['Candidate', 'Jeffries'] : ['Not Voting'])),
    vote(3, 'T100001', 3, 'Yea'), vote(4, 'T100002', 3, 'Nay'), vote(5, 'T100001', 4, 'Not Voting'), vote(6, 'T100002', 4, 'Nay'),
  ]
  // The daily totals: every "Not Voting" is a missed vote.
  const totals = (named) => [
    { politician_id: 'T100001', congress: 119, total_votes: 3, yea_count: 1, nay_count: 0, present_count: 0, not_voting_count: named ? 1 : 2, party_loyalty_pct: 100, politicians: people.T100001 },
    { politician_id: 'T100002', congress: 119, total_votes: 3, yea_count: 0, nay_count: 2, present_count: 0, not_voting_count: named ? 0 : 1, party_loyalty_pct: 100, politicians: people.T100002 },
  ]
  const seed = (named) => {
    Object.assign(db.responses, {
      votes: tableOf(votes(named)), recent_votes_with_details: tableOf(votes(named)), member_stats: tableOf(totals(named)), politicians: tableOf(Object.values(people)),
      roll_calls: tableOf([{ id: ID, question: QUESTION, official_result: OFFICIAL_WORD }, { id: 'house-119-1-3', question: 'On Passage', official_result: 'Passed' }, { id: 'house-119-1-4', question: 'On Motion to Adjourn', official_result: 'Failed' }]
        .map((r) => ({ ...r, description: null, bill_id: null, bills: null, voted_at: `2025-01-0${Number(r.id.at(-1)) + 1}` }))),
      roll_call_stats: { data: [] }, member_congress_terms: { data: [] }, bills: { data: [], count: 0 }, bill_cosponsors: { data: [], count: 0 },
    })
  }
  const down = { data: null, error: { message: 'connection lost' } }
  const ann = `/api/v1/members/${MEMBER.id}`
  const missed = (extra = {}) => getMemberVotes({ bioguide_id: MEMBER.id, position: 'Not Voting', ...extra })

  // Every place that shows this vote, this member or the latest votes, as text.
  const surfaces = async () => {
    const [vote, member, record] = [await getRollCallPage(ID), await getMemberPage(MEMBER.id), await getRecordPage(MEMBER.id)]
    const latest = { votes: await getHomeVotes(), schedule: { weeks: [] }, updatedAt: null }
    const who = { bioguide_id: MEMBER.id }
    const all = {
      'vote page': renderPage(shell, vote), 'vote Markdown': renderMarkdown(vote), 'member page': renderPage(shell, member), 'member Markdown': renderMarkdown(member),
      'record card': renderPage(shell, record), 'record Markdown': renderMarkdown(record), 'home page': renderHomePage(shell, latest), 'home Markdown': homeMarkdown(latest),
      'This Week': renderThisWeekPage(shell, latest), 'This Week Markdown': thisWeekMarkdown(latest),
      'API vote': await call(rollCallHandler, `/api/v1/votes/${ID}`), 'API votes': await call(listHandler, '/api/v1/votes'), 'API member votes': await call(memberVotesHandler, `${ann}/votes`),
      'API member stats': await call(memberStatsHandler, `${ann}/stats`), 'API stats': await call(statsHandler, '/api/v1/stats?type=attendance'),
      get_roll_call: await getRollCall({ congress: 119, chamber: 'house', session: 1, roll: 2 }), get_recent_votes: await getRecentVotes(),
      get_member: await getMember(who), get_member_record: await getMemberRecord(who), get_member_votes: await getMemberVotes(who),
      'fetch vote': await fetchDocument({ id: `vote:${ID}` }), 'fetch member': await fetchDocument({ id: `member:${MEMBER.id}` }),
    }
    return Object.fromEntries(Object.entries(all).map(([name, out]) => [name, typeof out === 'string' ? out : JSON.stringify(out)]))
  }
  const withoutNames = (c) => (c.ops.some(([op, columns]) => op === 'select' && /candidate/.test(columns)) ? MISSING_COLUMN : tableOf(votes(false))(c))

  // Before the migration and before the repair is how the live database stands on December 25, 2026.
  it.each([
    ['before the migration', false, withoutNames, []],
    ['before the repair', false, null, []],
    ['after the repair', true, null, ['vote page', 'vote Markdown', 'record card', 'record Markdown', 'home page', 'home Markdown', 'This Week', 'This Week Markdown', 'get_roll_call', 'get_recent_votes', 'get_member_record', 'fetch vote', 'fetch member']],
  ])('"Elected Speaker Name" is on no surface, and nobody is said to have won, %s', async (_when, named, reads, sayWhoWon) => {
    seed(named)
    if (reads) db.responses.votes = reads
    const all = await surfaces()
    expect(Object.keys(all).filter((name) => all[name].includes(OFFICIAL_WORD))).toEqual([])
    // One vote each: with the names in, no one was elected.
    expect(Object.keys(all).filter((name) => /No one elected|Johnson \(LA\) elected|Jeffries elected/.test(all[name]))).toEqual(sayWhoWon)
    expect(all['vote page']).toContain(QUESTION)
    expect(all['vote page'].includes('Those names are not in our record yet.')).toBe(!named)
  })

  it('no endpoint says these members missed the vote; an unknown position is null with a note', async () => {
    seed(false)
    const { data: ballot } = await call(rollCallHandler, `/api/v1/votes/${ID}`)
    expect(ballot.summary).toEqual({ yea: 0, nay: 0, present: 0, not_voting: null, total: 2 })
    expect(ballot).toMatchObject({ note: UNNAMED_NOTE, votes: [{ position: null, candidate: null }, { position: null, candidate: null }] })

    // Newest first: missed, voted, unknown. Every documented field is there.
    const { data: mine } = await call(memberVotesHandler, `${ann}/votes`)
    expect(mine.map((v) => [v.roll_call_id, v.position, v.position_note])).toEqual([['house-119-1-4', 'Not Voting', undefined], ['house-119-1-3', 'Yea', undefined], [ID, null, UNNAMED_NOTE]])
    expect(mine[2]).toHaveProperty('candidate', null)
    const { data: list } = await call(listHandler, '/api/v1/votes')
    expect(list.filter((v) => v.roll_call_id === ID).map((v) => [v.position, v.position_note, v.candidate])).toEqual([[null, UNNAMED_NOTE, null], [null, UNNAMED_NOTE, null]])
    expect(list.filter((v) => v.position === 'Not Voting')).toHaveLength(1)
  })

  it('the totals leave the ballot out, and the attendance ranking is right', async () => {
    seed(false)
    const note = expect.stringContaining('Not counted here: 1 election of the Speaker.')
    expect((await call(memberStatsHandler, `${ann}/stats`)).data.stats).toEqual([expect.objectContaining({ total_votes: 2, yea_count: 1, not_voting_count: 1, note })])
    const { data } = await call(statsHandler, '/api/v1/stats?type=attendance&limit=1')
    expect(data.rankings).toEqual([expect.objectContaining({ politician_id: 'T100002', total_votes: 2, not_voting_count: 0, attendance_pct: 100, note })])
    expect((await getMemberRecord({ bioguide_id: MEMBER.id })).this_congress).toMatchObject({ roll_calls: 2, votes_cast: 1, not_voting: 1, note })
    // The pages say it too.
    expect((await getRecordPage(MEMBER.id)).stats).toMatchObject({ total: 2, cast: 1, notVoting: 1 })
    expect((await getMemberPage(MEMBER.id)).stats).toMatchObject({ total_votes: 2, not_voting_count: 1 })
  })

  it('nobody is ranked by agreement with a party before their first yes or no', async () => {
    seed(true)
    const row = (id, yea, nay, pct) => ({ politician_id: id, congress: 119, total_votes: 12, yea_count: yea, nay_count: nay, present_count: 0, not_voting_count: 0, party_loyalty_pct: pct, politicians: people[id] })
    db.responses.member_stats = { data: [] }
    await call(statsHandler, '/api/v1/stats?type=party_loyalty')
    expect(db.ops('member_stats', 'or')).toEqual([['or', 'yea_count.gt.0,nay_count.gt.0']])
    db.responses.member_stats = { data: [row('T100001', 9, 3, 100)] }
    expect((await call(statsHandler, '/api/v1/stats?type=party_loyalty')).data.rankings).toEqual([expect.objectContaining({ politician_id: 'T100001', party_loyalty_pct: 100 })])
  })

  it('the MCP filter for missed votes leaves the ballot out and says which', async () => {
    seed(false)
    const out = await missed()
    expect(out).toMatchObject({ total: 1, votes: [{ roll_call_id: 'house-119-1-4', position: 'Not Voting' }] })
    expect(out.note).toBe(`Left out: 1 election of the Speaker (${ID}). ${UNNAMED_NOTE}`)
    // Outside the dates asked for there is nothing to leave out.
    expect(await missed({ since: '2025-01-05' })).not.toHaveProperty('note')
    expect((await missed({ until: '2025-01-03' }))).toMatchObject({ total: 0, votes: [], note: expect.stringContaining(`Left out: 1 election of the Speaker (${ID})`) })
    // Without the filter the vote is listed, as unknown.
    expect((await getMemberVotes({ bioguide_id: MEMBER.id })).votes.map((v) => v.position)).toEqual(['Not Voting', 'Yea', null])
  })

  it('with the names in, everything is as stored, and the notes are gone', async () => {
    seed(true)
    const { data: ballot } = await call(rollCallHandler, `/api/v1/votes/${ID}`)
    expect(ballot.summary).toMatchObject({ not_voting: 0, total: 2, candidates: [{ candidate: 'Jeffries', votes: 1 }, { candidate: 'Johnson (LA)', votes: 1 }] })
    expect((await call(memberVotesHandler, `${ann}/votes`)).data.map((v) => v.candidate ?? v.position)).toEqual(['Not Voting', 'Yea', 'Johnson (LA)'])
    expect((await call(memberStatsHandler, `${ann}/stats`)).data.stats[0]).toMatchObject({ total_votes: 3, not_voting_count: 1 })
    expect((await call(statsHandler, '/api/v1/stats?type=attendance')).data.rankings.map((r) => [r.politician_id, r.total_votes, r.not_voting_count])).toEqual([['T100002', 3, 0], ['T100001', 3, 1]])
    expect(await missed()).toMatchObject({ total: 1 })
    for (const out of [ballot, await missed(), await call(memberVotesHandler, `${ann}/votes`), await call(memberStatsHandler, `${ann}/stats`), await call(statsHandler, '/api/v1/stats?type=attendance')]) {
      expect(JSON.stringify(out)).not.toMatch(/position_note|"note"/)
    }
  })

  it('a member who was absent from a ballot with names did miss it', async () => {
    seed(true)
    db.responses.votes = tableOf(votes(true).map((v) => (v.id === 1 ? { ...v, position: 'Not Voting', candidate: null } : v)))
    expect((await call(rollCallHandler, `/api/v1/votes/${ID}`)).data).toMatchObject({ summary: { not_voting: 1 }, votes: [{ candidate: 'Jeffries' }, { position: 'Not Voting' }] })
    expect((await call(memberVotesHandler, `${ann}/votes`)).data.map((v) => v.position)).toEqual(['Not Voting', 'Yea', 'Not Voting'])
    expect(await missed()).toMatchObject({ total: 2 })
  })

  it.each([['roll_calls', down], ['votes', (c) => (c.ops.some(([op, k, v]) => op === 'eq' && k === 'position' && v === 'Candidate') ? down : tableOf(votes(false))(c))]])(
    'a failed read of %s is an error, never a missed vote', async (table, answer) => {
      seed(false)
      db.responses[table] = answer
      const failsOrIsUnknown = ({ status, data }) => {
        if (status === 500) return
        const rows = [data.votes ?? data].flat().filter((v) => v.roll_call_id === ID || data.roll_call_id === ID)
        expect(rows.length).toBeGreaterThan(0)
        expect(rows.every((v) => v.position === null)).toBe(true)
      }
      for (const [handler, url] of [[rollCallHandler, `/api/v1/votes/${ID}`], [memberVotesHandler, `${ann}/votes`], [listHandler, '/api/v1/votes']]) failsOrIsUnknown(await call(handler, url))
      expect((await call(memberStatsHandler, `${ann}/stats`)).status).toBe(500)
      expect((await call(statsHandler, '/api/v1/stats?type=attendance')).status).toBe(500)
      expect(await missed()).toEqual({ error: 'Vote lookup failed' })
      await expect(getRecordPage(MEMBER.id)).rejects.toThrow('connection lost')
      await expect(getMemberPage(MEMBER.id)).rejects.toThrow('connection lost')
    })
})
