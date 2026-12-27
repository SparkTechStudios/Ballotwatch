import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { shell } from '../fixtures/pages.js'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'
const db = makeSupabaseMock()
vi.mock("../../api/_lib/supabase.js", () => ({ supabaseAdmin: { from: (table) => db.from(table) } }))
import handler from '../../api/prerender.js'
import { TERM_START } from '../../src/data/newCongress'
import { isGatedPath } from '../../shared/access'
import { groups, directory, senators, representatives, sources } from '../../src/data/transition'
import { staticContent } from '../../api/_lib/staticContent'

it('keeps the election snapshot public and gates every unique new profile', () => {
  const people = [...senators, ...representatives]
  expect(isGatedPath(directory)).toBe(false)
  expect(senators).toHaveLength(19)
  expect(people).toHaveLength(136)
  expect(new Set(people.map(p => p.slug)).size).toBe(people.length)
  const { html, markdown } = staticContent(directory)
  for (const person of people) {
    expect(person.slug).toMatch(/^[a-z0-9-]+$/)
    expect(isGatedPath(person.path)).toBe(true)
    expect(html).toContain(person.name.replaceAll("'", '&#39;'))
    expect(markdown.join(' ')).toContain(person.name)
  }
  expect(groups[3].rows.find(m => m.name === 'Julia Letlow').status).toBe('Moving to the Senate')
  expect(senators.find(m => m.code === 'OK').status).toBe('Already serving')
})

// The House Clerk's own list of the next House, all 441 seats.
it('lists every new House member on the Clerk\'s list, with the same seat, name and party', () => {
  const clerk = JSON.parse(readFileSync('test/fixtures/house120Clerk.json', 'utf8')).members
  const words = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.,'’]/g, '').split(/[\s-]+/)
  // New: not in the 119th Congress. Aisha Wahab won California's 14th early and already serves.
  const fresh = clerk.filter(([seat, , , prior]) => prior !== 119 || seat === 'CA14')
  expect(representatives.map((m) => m.code).sort()).toEqual(fresh.map(([seat]) => seat).sort())
  for (const [seat, official, party] of fresh) {
    const ours = representatives.find((m) => m.code === seat)
    expect([seat, ours.party[0]]).toEqual([seat, party])
    // Our names are short: no middle names, and two members go by Chris and Bob.
    const other = words(ours.name).filter((w) => !words(official).includes(w))
    expect([seat, other]).toEqual([seat, { PA3: ['chris'], PA7: ['bob'] }[seat] || []])
  }
  // Nobody on the "leaving" list is on the Clerk's list.
  const leaving = groups.find((g) => g.title === 'Leaving the House').rows
  const back = leaving.filter((m) => clerk.some(([, official]) => words(m.name).every((w) => words(official).includes(w))))
  expect(back).toEqual([])
  expect(leaving.filter((m) => /^Louisiana District [56]$/.test(m.seat)).map((m) => m.name)).toEqual(['Julia Letlow', 'Cleo Fields'])
})

it('names the Clerk\'s list first among the House sources, on the served page too', () => {
  const house = sources.find(([label]) => label.startsWith('House'))
  expect(house).toEqual(['House election list', 'https://clerk.house.gov/xml/lists/unofficial-120-member-elect-data.xml'])
  const { html, markdown } = staticContent(directory)
  expect(html).toContain('Gabe Firment · Louisiana District 5 · Republican')
  expect(html).toContain('href="' + house[1] + '"')
  expect(markdown).toContain('- Blake Miguez · Louisiana District 6 · Republican')
  expect(html).not.toContain('awaiting runoffs')
})

// senate.gov/states/OH, /OK and /SC: who held each seat, and until when.
it('knows the Senate seats that changed hands before January', () => {
  const status = (name) => senators.find((m) => m.name === name).status
  expect(['Sherrod Brown', 'Kevin Hern', 'Annie Andrews'].map(status)).toEqual(['Already serving', 'Already serving', 'Elected in 2026'])
  const leaving = groups.find((g) => g.title === 'Leaving the Senate')
  expect(leaving.rows.filter((m) => m.seat === 'South Carolina').map((m) => m.name)).toEqual(['Darline Graham'])
  expect(leaving.note).toContain('Alan Armstrong left office on November 30 and Jon Husted on December 15.')
})

it('pairs each incoming and outgoing senator with a distinct credited local JPEG', () => {
  const people = [...senators, ...groups.find(g => g.title === 'Leaving the Senate').rows]
  const credits = readFileSync('public/senate-120/credits.txt', 'utf8')
  expect(new Set(people.map(p => p.portrait)).size).toBe(people.length)
  for (const { name, portrait } of people) {
    expect(credits).toContain(name + ' — ')
    expect(portrait).toBe('/senate-120/' + name.toLowerCase().replaceAll(' ', '-') + '.jpg')
    expect(readFileSync('public' + portrait).readUInt16BE(0)).toBe(0xffd8)
  }
})

describe('the served page at noon on January 3, 2027', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); db.reset() })
  const MEMBERS = [
    { id: 'M001212', name: 'Barry Moore', chamber: 'house', state: 'AL' }, // still with his old seat
    { id: 'T000001', name: 'Josh Turek', chamber: 'senate', state: 'IA' }, // the Senate's list has no ids
    { id: 'N000026', name: 'Troy Nehls', chamber: 'house', state: 'TX' }, // the brother of Trever Nehls, in the same seat before
  ]
  async function served(now, accept = 'text/html') {
    vi.useFakeTimers({ toFake: ['Date'], now })
    vi.stubGlobal('fetch', async () => ({ ok: true, text: async () => shell }))
    const headers = {}
    const res = { setHeader(name, value) { headers[name] = value }, end(body) { this.body = body } }
    await handler({ headers: { host: 'www.ballotwatch.io', accept }, query: { kind: 'static', page: 'incoming-congress' } }, res)
    return { body: res.body, status: res.statusCode, cache: headers['Cache-Control'] }
  }

  it('says who is joining one second before, and no copy of that outlives noon', async () => {
    const { body, cache } = await served(TERM_START - 1000)
    expect(body).toContain('<h1>Who’s Joining Congress?</h1>')
    expect(body).toContain('The 120th Congress begins January 3, 2027. We last checked these lists against the official House and Senate lists on December 27, 2026.')
    expect(body).toContain('<h2>Leaving the House</h2>')
    expect(body).toContain('<li>Sherrod Brown · Ohio · Democrat · Already serving</li>')
    expect(cache).toBe('public, s-maxage=1, stale-while-revalidate=0')
    expect(db.tables()).toEqual([])
  })

  it('says who is new one second after, and links each member our database has', async () => {
    db.responses.politicians = tableOf(MEMBERS)
    const { body, cache } = await served(TERM_START + 1000)
    expect(body).toContain('<title>New Members of the 120th Congress and Who Left | BallotWatch</title>')
    expect(body).toContain('<h1>Who’s New in Congress?</h1>')
    expect(body).toContain('The 120th Congress began January 3, 2027. We last checked')
    expect(body).toContain('<li><a href="/politician/M001212-barry-moore">Barry Moore</a> · Alabama · Republican</li>')
    expect(body).toContain('<li><a href="/politician/T000001-josh-turek">Josh Turek</a> · Iowa · Democrat</li>')
    expect(body).toContain('<li>Trever Nehls · Texas District 22 · Republican</li>')
    expect(body).toContain('<li>Sherrod Brown · Ohio · Democrat · Took office in 2026</li>')
    expect(body).toContain('<li>Barry Moore · Alabama District 1 · Moved to the Senate</li>')
    // These two are senators until they take office as governors, on January 4 and 16.
    expect(body).toContain('<h2>Left or Leaving the Senate</h2>\n<p>Alan Armstrong left office on November 30 and Jon Husted on December 15. Amy Klobuchar and Marsha Blackburn were elected governor and leave')
    expect(body).not.toMatch(/Joining Congress|begins January 3|Already serving|Moving to|<h2>Leaving/)
    expect(cache).toBe('public, s-maxage=3600, stale-while-revalidate=86400')
    const markdown = (await served(TERM_START + 1000, 'text/markdown')).body
    expect(markdown).toContain('- [Barry Moore](https://www.ballotwatch.io/politician/M001212-barry-moore) · Alabama · Republican')
    expect(markdown).toContain('- Trever Nehls · Texas District 22 · Republican')
  })

  it('still lists everybody when the database gives no answer, and asks again soon', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    db.responses.politicians = { data: null, error: { message: 'down' } }
    const { body, status, cache } = await served(TERM_START + 1000)
    expect(status).toBe(200)
    expect(body).toContain('<li>Barry Moore · Alabama · Republican</li>')
    expect(cache).toBe('public, s-maxage=60, stale-while-revalidate=600')
  })

  it('knows the official id of every new House member and of the senators who were in Congress before', () => {
    const ids = [...senators, ...representatives].map((m) => m.id).filter(Boolean)
    expect(ids.every((id) => /^[A-Z]\d{6}$/.test(id))).toBe(true)
    expect(new Set(ids).size).toBe(representatives.length + 8)
    expect(representatives.filter((m) => !m.id)).toEqual([])
  })
})
