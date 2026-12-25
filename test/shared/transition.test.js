import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
vi.mock("../../api/_lib/supabase.js", () => ({ supabaseAdmin: {} }))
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
