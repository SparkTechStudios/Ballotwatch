// One rule says who serves (shared/memberService.js). These are real members,
// loaded and rendered the way the site does it: the member page, its
// structured data and Markdown, the record card, and the share image.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSupabaseMock } from '../fixtures/supabaseChain.js'
import { shell } from '../fixtures/pages.js'
import { cases } from '../fixtures/memberService.json'

const db = makeSupabaseMock()
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: (t) => db.from(t) } }))
vi.mock('@vercel/og', () => ({ ImageResponse: class {} }))

import { getMemberPage, getMembersIndex, getRecordPage } from '../../api/_lib/pages.js'
import { renderPage } from '../../api/_lib/renderPage.js'
import { renderMarkdown } from '../../api/_lib/markdown.js'
import { renderMembersPage, membersMarkdown } from '../../api/_lib/renderMembers.js'
import { renderRecordCard } from '../../api/og.js'
import { fetchRecordCardData } from '../../api/_lib/recordCard.js'
import { _resetEtlMetaCache } from '../../api/_lib/etlMeta.js'

const TODAY = '2026-12-25T15:00:00Z'
const NOTE = 'The 120th Congress began January 3, 2027. We are still updating who serves in it.'
const rowsOf = (start) => cases.find((c) => c.name.startsWith(start)).rows

// `politicians` as it is today: the party as a word and never a district.
const PEOPLE = {
  graham: { id: 'G000359', name: 'Lindsey Graham', chamber: 'senate', state: 'SC', party: 'Republican', rows: rowsOf('Lindsey Graham') },
  husted: { id: 'H001104', name: 'Jon Husted', chamber: 'senate', state: 'OH', party: 'Republican', rows: rowsOf('Jon Husted joined') },
  brown: { id: 'B000944', name: 'Sherrod Brown', chamber: 'senate', state: 'OH', party: 'Democrat', rows: rowsOf('Sherrod Brown') },
  norton: { id: 'N000147', name: 'Eleanor Norton', chamber: 'house', state: 'DC', party: 'Democrat', rows: rowsOf('Eleanor Holmes Norton, a delegate') },
  titus: { id: 'T000468', name: 'Dina Titus', chamber: 'house', state: 'NV', party: 'Democrat', rows: rowsOf('Dina Titus') },
  hern: { id: 'H001082', name: 'Kevin Hern', chamber: 'senate', state: 'OK', party: 'Republican', rows: rowsOf('Kevin Hern') },
}

function seed(person) {
  const { rows, ...profile } = person
  db.responses.politicians = { data: { ...profile, district: null, photo_url: null } }
  db.responses.member_congress_terms = { data: [...rows].reverse() }
  db.responses.member_stats = { data: { congress: 119, total_votes: 10, yea_count: 5, nay_count: 4, present_count: 0, not_voting_count: 1, party_loyalty_pct: 90 } }
  db.responses.votes = { count: 0, data: [] }
}

const text = (node) => (Array.isArray(node) ? node.map(text).join(' ') : node && typeof node === 'object' ? text(node.props?.children) : String(node ?? ''))
const jsonLd = (html, type) => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((b) => b['@type'] === type)

async function surfaces(person, now = TODAY) {
  vi.setSystemTime(new Date(now))
  seed(person)
  const member = await getMemberPage(person.id)
  const record = await getRecordPage(person.id)
  const page = renderPage(shell, member)
  const recordPage = renderPage(shell, record)
  return {
    kicker: /<p class="pol-kicker">(.*?)<span/.exec(page)[1],
    service: /<p class="pol-standfirst">(.*?)<\/p>/.exec(page)?.[1] ?? '',
    history: [...page.matchAll(/<li>(\d+\w\w Congress · .*?)<\/li>/g)].map((m) => m[1]),
    person: jsonLd(page, 'Person'),
    markdown: renderMarkdown(member),
    page,
    recordSeat: /<p class="rec-seat">(.*?) · <span/.exec(recordPage)[1],
    recordLine: /<p class="rec-since">(.*?)<\/p>/.exec(recordPage)?.[1] ?? '',
    recordPerson: jsonLd(recordPage, 'ProfilePage').mainEntity,
    recordMarkdown: renderMarkdown(record),
    recordPage,
    card: text(renderRecordCard({}, await fetchRecordCardData(person.id, db))),
  }
}

beforeEach(() => { db.reset(); _resetEtlMetaCache(); vi.useFakeTimers({ toFake: ['Date'] }) })
afterEach(() => vi.useRealTimers())

describe('somebody who left', () => {
  it('is a former senator with the last day, and nothing says they still serve', async () => {
    const s = await surfaces(PEOPLE.graham)
    expect(s.kicker).toBe('Former U.S. Senator for South Carolina')
    expect(s.service).toBe('Served from 1995 to July 11, 2026.')
    expect(s.history.slice(0, 2)).toEqual(['119th Congress · Senate · SC · 2025 to July 11, 2026', '118th Congress · Senate · SC · 2023 to 2025'])
    expect(s.person.description).toMatch(/^Lindsey Graham, former U\.S\. Senator from South Carolina\. /)
    expect(s.person).not.toHaveProperty('jobTitle')
    expect(s.person).not.toHaveProperty('workLocation')
    expect(s.person.memberOf).toEqual({
      '@type': 'OrganizationRole', memberOf: { '@type': 'Organization', name: 'United States Senate' }, startDate: '2003-01-03', endDate: '2026-07-11',
    })
    expect(s.markdown).toContain('- Seat: Former Senator, SC\n- Served from 1995 to July 11, 2026.\n')
    expect(s.markdown).toContain('- 119th Congress, senate, SC, 2025 to July 11, 2026\n- 118th Congress, senate, SC, 2023 to 2025\n')

    expect(s.recordSeat).toBe('Former Senator · South Carolina · Senate')
    expect(s.recordLine).toBe('Served from 1995 to July 11, 2026.')
    expect(s.recordPerson).not.toHaveProperty('jobTitle')
    expect(s.recordMarkdown).toContain('- Seat: Former Senator, SC\n')
    expect(s.recordMarkdown).toContain('- Served from 1995 to July 11, 2026.\n')
    expect(s.card).toContain('Republican · Former Senator · South Carolina')
    for (const copy of [s.page, s.recordPage, s.markdown, s.recordMarkdown, s.card]) {
      expect(copy).not.toMatch(/Serving|to present|died|death|resign/i)
    }
  })

  it('who also joined in the middle of the Congress gets both dates', async () => {
    const s = await surfaces(PEOPLE.husted)
    expect(s.service).toBe('Served from 2025 to December 15, 2026.')
    expect(s.history).toEqual(['119th Congress · Senate · OH · January 21, 2025 to December 15, 2026'])
    expect(s.recordLine).toBe('Served from 2025 to December 15, 2026.')
  })
})

describe('somebody who serves', () => {
  it('and came back is not said to have served all along', async () => {
    const s = await surfaces(PEOPLE.brown)
    expect(s.kicker).toBe('U.S. Senator for Ohio')
    expect(s.service).toBe('Serving since December 15, 2026. Served before from 1993 to 2025.')
    expect(s.history.slice(0, 2)).toEqual(['119th Congress · Senate · OH · since December 15, 2026', '118th Congress · Senate · OH · 2023 to 2025'])
    expect(s.person).toMatchObject({ jobTitle: 'United States Senator', memberOf: { startDate: '2026-12-15' } })
    expect(s.person.memberOf).not.toHaveProperty('endDate')
    expect(s.recordLine).toBe('Serving since December 15, 2026. Served before from 1993 to 2025.')
  })

  it('without a break keeps the words the site had', async () => {
    const s = await surfaces({ ...PEOPLE.norton, id: 'P000197', name: 'Nancy Pelosi', state: 'CA', rows: PEOPLE.norton.rows.map((r) => ({ ...r, state: 'CA', district: '11' })) })
    expect(s.kicker).toBe('U.S. Representative for California&#39;s 11th district')
    expect(s.service).toBe('Serving since 1991, 35 years in Congress.')
    expect(s.history.slice(0, 2)).toEqual(['119th Congress · House · CA-11 · since 2025', '118th Congress · House · CA-11 · 2023 to 2025'])
    expect(s.person.description).toMatch(/^Nancy Pelosi, U\.S\. Representative for California district 11\. /)
    expect(s.person).toMatchObject({ jobTitle: 'United States Representative', workLocation: { name: 'California district 11' }, memberOf: { startDate: '1991-01-03' } })
    expect(s.recordSeat).toBe('Representative · California district 11 · House')
    expect(s.recordLine).toBe('Serving in the 119th Congress since January 3, 2025.')
    expect(s.card).toContain('Democrat · Representative · California district 11')
  })

  it('as a delegate is a delegate everywhere, for a place without a district number', async () => {
    const s = await surfaces(PEOPLE.norton)
    expect(s.kicker).toBe('U.S. Delegate for the District of Columbia')
    expect(s.history[0]).toBe('119th Congress · House · DC · since 2025')
    expect(s.person.jobTitle).toBe('United States Delegate')
    expect(s.recordPerson.jobTitle).toBe('United States Delegate')
    expect(s.markdown).toContain('- Seat: Delegate, DC\n')
    expect(s.recordMarkdown).toContain('- Seat: Delegate, DC\n')
    expect(s.card).toContain('Democrat · Delegate · District of Columbia')
    for (const copy of [s.page, s.recordPage, s.markdown, s.recordMarkdown]) expect(copy).not.toMatch(/DC-|Representative, DC/)

    const resident = await surfaces({ ...PEOPLE.norton, state: 'PR', rows: PEOPLE.norton.rows.map((r) => ({ ...r, state: 'PR' })) })
    expect(resident.kicker).toBe('U.S. Resident Commissioner for Puerto Rico')
    expect(resident.person.jobTitle).toBe('United States Resident Commissioner')
  })

  it('after a move to the other chamber is shown in the seat of today', async () => {
    // Even while his profile still says House.
    const s = await surfaces({ ...PEOPLE.hern, chamber: 'house' })
    expect(s.kicker).toBe('U.S. Senator for Oklahoma')
    expect(s.history.slice(0, 3)).toEqual([
      '119th Congress · Senate · OK · since November 30, 2026',
      '119th Congress · House · OK-1 · 2025 to November 30, 2026',
      '118th Congress · House · OK-1 · 2023 to 2025',
    ])
    expect(s.person.memberOf).toMatchObject({ memberOf: { name: 'United States Senate' }, startDate: '2026-11-30' })
    // One service without a break, so in this Congress since its first day.
    expect(s.recordLine).toBe('Serving in the 119th Congress since January 3, 2025.')
    expect(s.recordPage).toContain('https://www.senate.gov/legislative/votes_new.htm')
  })
})

describe('while nobody can say', () => {
  it('the first hours of a Congress call nobody former and nobody a member of it', async () => {
    const s = await surfaces(PEOPLE.titus, '2027-01-03T17:00:00Z')
    // No district: the lines of the new Congress can be others.
    expect(s.kicker).toBe('U.S. House, Nevada')
    expect(s.service).toBe(NOTE)
    expect(s.history[0]).toBe('119th Congress · House · NV-1 · 2025 to 2027')
    expect(s.person.description).toMatch(/^Dina Titus, U\.S\. House, Nevada\. /)
    expect(s.recordSeat).toBe('Nevada · House')
    expect(s.recordLine).toBe(NOTE)
    expect(s.markdown).toContain(`- Seat: House, NV\n- ${NOTE}\n`)
    expect(s.card).toContain('Democrat · House · Nevada')
    for (const key of ['jobTitle', 'workLocation', 'memberOf']) expect(s.person).not.toHaveProperty(key)
    for (const copy of [s.page, s.recordPage, s.markdown, s.recordMarkdown, s.card]) expect(copy).not.toMatch(/former|Serving|Senator|Representative/)

    // A minute earlier she still serves, and somebody who had left before stays former.
    expect((await surfaces(PEOPLE.titus, '2027-01-03T16:59:00Z')).service).toBe('Serving since 2013. Served before from 2009 to 2011.')
    expect((await surfaces(PEOPLE.graham, '2027-01-03T17:00:00Z')).kicker).toBe('Former U.S. Senator for South Carolina')
  })

  it('somebody who is back, and votes before the list has them, is not called former', async () => {
    vi.setSystemTime(new Date(TODAY))
    const back = { ...PEOPLE.titus, rows: PEOPLE.titus.rows.filter((r) => r.congress < 119).map((r) => ({ ...r, term_end: r.term_end ?? '2025-01-03' })) }
    const read = async (voted_at) => {
      seed(back)
      db.responses.votes = { count: 1, data: [{ roll_call_id: 'house-119-2-300', position: 'Yea', voted_at, source_url: null, bill_id: null, bills: null }] }
      db.responses.roll_calls = { data: [] }
      db.responses.roll_call_stats = { data: [] }
      const member = await getMemberPage(back.id)
      const record = await getRecordPage(back.id)
      return [renderPage(shell, member), renderMarkdown(member), renderPage(shell, record), renderMarkdown(record)]
    }
    for (const out of await read('2026-12-12')) expect(out).not.toMatch(/Former|Served from/)
    // With votes from their last term only, they left.
    expect((await read('2024-12-20'))[0]).toContain('Former U.S. Representative')
  })

  it('rows without checked dates get no claim and no note', async () => {
    const s = await surfaces({ ...PEOPLE.norton, rows: PEOPLE.norton.rows.map((r) => ({ ...r, term_end: null, source: 'congress_gov' })) })
    expect(s.kicker).toBe('U.S. House, the District of Columbia')
    expect(s.service).toBe('')
    expect(s.recordLine).toBe('')
    expect(s.history.slice(0, 2)).toEqual(['119th Congress · House · DC', '118th Congress · House · DC'])
  })
})

it('the share image calls nobody former who votes again after two years', async () => {
  vi.setSystemTime(new Date('2027-01-03T22:00:00Z'))
  const gone = { ...PEOPLE.titus, rows: [{ congress: 118, chamber: 'house', state: 'NV', district: '1', party: 'D', term_start: '2023-01-03', term_end: '2025-01-03', source: 'congress_legislators' }] }
  const card = async (voted_at) => {
    seed(gone)
    db.responses.votes = { data: { voted_at } }
    return text(renderRecordCard({}, await fetchRecordCardData(gone.id, db)))
  }
  expect(await card('2024-12-20')).toContain('Former Representative')
  expect(await card('2027-01-03')).toContain('Democrat · House · Nevada')
})

describe('the members index', () => {
  const everyone = Object.values(PEOPLE)
  const seedAll = () => {
    db.responses.politicians = { data: everyone.map(({ rows, ...p }) => ({ ...p, district: null })) }
    db.responses.member_stats = (call) => (call.ops.some(([op]) => op === 'maybeSingle') ? { data: { congress: 119 } } : { data: everyone.map((p) => ({ politician_id: p.id })) })
    db.responses.member_congress_terms = (call) => {
      const [, , wanted] = call.ops.find(([op, column]) => op === 'in' && column === 'congress')
      return { data: everyone.flatMap((p) => p.rows.filter((r) => wanted.includes(r.congress)).map((r) => ({ ...r, bioguide_id: p.id }))) }
    }
  }
  const names = (html) => Object.fromEntries([...html.matchAll(/<h2>(.*?)<\/h2>(.*?)<\/section>/gs)].map(([, h, body]) => [h, [...body.matchAll(/">([^<]*)<\/a>/g)].map((m) => m[1])]))

  it('lists who left under former members and everybody else in their chamber', async () => {
    vi.setSystemTime(new Date(TODAY))
    seedAll()
    const html = renderMembersPage(shell, await getMembersIndex())
    expect(names(html)).toEqual({
      Senate: ['Kevin Hern', 'Sherrod Brown'],
      'House of Representatives': ['Dina Titus'],
      'Delegates and Resident Commissioner': ['Eleanor Norton'],
      'Former Members': ['Jon Husted', 'Lindsey Graham'],
    })
    expect(html).not.toContain('still updating')
  })

  it('in the first hours of a Congress keeps everybody in their chamber and says why', async () => {
    vi.setSystemTime(new Date('2027-01-03T17:00:00Z'))
    seedAll()
    const data = await getMembersIndex()
    const html = renderMembersPage(shell, data)
    expect(names(html)['Former Members']).toEqual(['Jon Husted', 'Lindsey Graham'])
    expect(names(html)['House of Representatives']).toEqual(['Dina Titus'])
    expect(html).toContain(`<p class="ip-lede">${NOTE}</p>`)
    expect(JSON.parse(/id="__bw_page">(.*?)<\/script>/s.exec(html)[1]).note).toBe(NOTE)
    expect(membersMarkdown(data)).toContain(NOTE)
  })
})
