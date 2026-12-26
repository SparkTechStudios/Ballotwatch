// @vitest-environment node
import type { PGlite } from '@electric-sql/pglite'
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { backfillOneType } from '../../etl/backfillBills'
import { leftToDo, makePlan, readStored, reasonToStop, rememberDates, reportPlan, syncBillFacts, takeOut, undo, undoFor, writePlan, type Plan, type Stored } from '../../etl/billFacts'
import { committeeRoutings, cosponsorRows, type CommitteeItem } from '../../etl/billRows'
import type { ListedBill } from '../../etl/extractIntroducedBills'
import { upsertBillCommitteeRoutings, upsertBillCosponsors } from '../../etl/load'
import { logger } from '../../etl/utils'
import { bill, changedOn, govinfo, numbered, textOn, zipOf } from './billFiles'
import { DATABASE_START, openDatabase, postgrest, query, type Sent } from './speakerDatabase'

// Until December 2026 BallotWatch had the sponsor of one bill in four, because
// it asked Congress.gov for them one by one.

const CHRISTMAS = new Date('2026-12-25T15:00:00Z')
const TYPES = ['hr', 's', 'hres', 'sres', 'hjres', 'sjres', 'hconres', 'sconres']
/** All eight files, empty but for the bills given. */
const files = (bills: Record<string, string[]>, congress = 119) => Object.fromEntries(TYPES.map((t) => [`${congress}-${t}`, zipOf(...(bills[t] ?? []))]))
const PUBLISHED = files({
  hr: [bill('ordinary'), bill('committees')], s: [bill('noPolicyArea'), bill('oldTitle')], sres: [bill('withdrawn')], sjres: [bill('jointResolution')],
})

const sqlFile = (name: string) => readFileSync(new URL(`../../supabase/${name}`, import.meta.url), 'utf8')
const part = (sql: string, start: string, end: string) => sql.slice(sql.indexOf(start), sql.indexOf(end, sql.indexOf(start)) + end.length)
const TABLES = [
  part(sqlFile('schema.sql'), 'CREATE TABLE IF NOT EXISTS bills (', ');'),
  part(sqlFile('schema.sql'), 'CREATE OR REPLACE FUNCTION update_updated_at_column()', 'LANGUAGE plpgsql;'),
  part(sqlFile('schema.sql'), 'CREATE TRIGGER update_bills_updated_at', ';'),
  sqlFile('migrations/006_bill_sponsor_and_routing.sql'),
  part(sqlFile('schema.sql'), 'CREATE TABLE IF NOT EXISTS etl_metadata (', ');'),
].join('\n')

// As the old import left them on December 25, 2026.
const STORED = `
  INSERT INTO bills (id, title, introduced_at, policy_area, summary, crs_summary, legislative_stage, source_url, created_at) VALUES
    ('119-hr-3625', 'To prohibit the allocation of funds to the National Endowment for Democracy.', '2025-06-03', NULL, 'Our words', 'Their words', 'referred', 'https://www.congress.gov/bill/119th-congress/house-bill/3625', '2025-06-10'),
    ('119-hr-3924', 'Wildfire Risk Evaluation Act', '2025-06-11', 'Emergency Management', NULL, NULL, 'committee', 'https://www.congress.gov/bill/119th-congress/house-bill/3924', '2025-06-12'),
    ('119-s-5957', 'A bill to improve the Federal judiciary.', NULL, 'Law', NULL, NULL, NULL, 'https://www.congress.gov/bill/119th-congress/senate-bill/5957', '2026-12-16'),
    ('119-sres-499', 'A resolution supporting the goals and ideals of "Creutzfeldt-Jakob Disease (CJD) Awareness Day".', '2025-11-18', 'Health', NULL, NULL, 'referred', 'https://www.congress.gov/bill/119th-congress/senate-resolution/499', '2025-11-19'),
    ('119-sjres-48', 'SJRES 48', NULL, NULL, NULL, NULL, NULL, 'https://www.congress.gov/bill/119th-congress/senate-joint-resolution/48', '2025-04-11'),
    ('119-hr-6', 'Reserved for the Speaker.', NULL, NULL, NULL, NULL, 'unknown', 'https://www.congress.gov/bill/119th-congress/house-bill/6', '2025-01-05'),
    ('118-hr-3625', 'A bill of the Congress before', '2023-05-24', NULL, NULL, NULL, 'referred', 'https://www.congress.gov/bill/118th-congress/house-bill/3625', '2025-01-05'),
    ('1200-hr-1', 'Not a Congress we know', NULL, NULL, NULL, NULL, NULL, 'x', '2025-01-05');
  INSERT INTO bill_cosponsors VALUES
    ('119-sres-499', 'H000273', '2026-07-13', NULL, '2026-07-14'),
    ('119-sres-499', 'Z000001', '2026-07-20', NULL, '2026-07-21'),
    ('118-hr-3625', 'G000603', '2023-06-01', NULL, '2025-01-05');
  INSERT INTO bill_committee_routings VALUES
    ('119-hr-3924', 'HSII00', 'Natural Resources Committee', 'HSII10', 'Federal Lands Subcommittee', 'House', '2026-05-14', 'discharged_from', '2026-05-15', '2026-05-15'),
    ('119-hr-3924', 'HSAG00', 'Agriculture Committee', NULL, NULL, 'House', '2025-06-11', 'referred_to', '2025-06-12', '2025-06-12');
`

let pg: PGlite
const sent: Sent[] = []
const db = createClient('http://database.test', 'key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (...args) => postgrest(pg, sent)(...args) },
})
beforeAll(async () => {
  pg = await openDatabase()
  for (const level of ['info', 'warn'] as const) vi.spyOn(logger, level).mockImplementation(() => {})
}, DATABASE_START)
afterAll(async () => { vi.restoreAllMocks(); await pg.close() })
beforeEach(async () => {
  await pg.exec(`DROP SCHEMA public CASCADE; CREATE SCHEMA public; ${TABLES} ${STORED}`)
  sent.length = 0
  for (const level of ['info', 'warn'] as const) vi.mocked(logger[level]).mockClear()
})

const look = async (published = PUBLISHED, congress = 119) => {
  const stored = await readStored(db, congress)
  return { stored, plan: await makePlan(stored, congress, { fetchFile: govinfo(published) }) }
}
const fill = async (published = PUBLISHED) => {
  const { plan } = await look(published)
  await writePlan(db, plan)
  return plan
}
const night = (published = PUBLISHED, over: Partial<Parameters<typeof syncBillFacts>[1]> = {}) =>
  syncBillFacts(db, { congress: 119, now: CHRISTMAS, fetchFile: govinfo(published), ...over })
const billRow = async (id: string) => (await query(pg, `SELECT * FROM bills WHERE id = '${id}'`))[0]
const cosponsorsOf = async (id: string) =>
  (await query(pg, `SELECT bioguide_id, cosponsored_at::text, withdrawn_at::text FROM bill_cosponsors WHERE bill_id = '${id}' ORDER BY 1`)).map((r) => Object.values(r))
const committeesOf = async (id: string) =>
  (await query(pg, `SELECT committee_code, subcommittee_code, referred_at::text, activity_type FROM bill_committee_routings WHERE bill_id = '${id}' ORDER BY 1, 2 NULLS FIRST`)).map((r) => Object.values(r))
const writes = () => sent.filter((s) => s.method !== 'GET')
/** How new the records behind our rows are, as the import remembers it. */
const datesOf = async (congress = 119): Promise<Record<string, number>> =>
  JSON.parse((await query(pg, `SELECT value FROM etl_metadata WHERE key = 'bill_dates_${congress}'`))[0]?.value ?? '{}')
/** Congress.gov's own list of the day. */
const listOf = (bills: Record<string, [title: string, lastAction?: string]>) => new Map(Object.entries(bills).map(([id, [title, text]]): [string, ListedBill] => {
  const [congress, type, number] = id.split('-')
  return [id, { congress: Number(congress), type: type.toUpperCase(), number: Number(number), title, ...(text ? { latestAction: { text } } : {}) }]
}))
/** Every row, without the times the database sets itself. */
const everything = async () => ({
  bills: await query(pg, 'SELECT id, title, introduced_at::text, policy_area, summary, crs_summary, sponsor_bioguide_id, sponsor_name, sponsor_party, sponsor_state, legislative_stage, source_url, created_at FROM bills ORDER BY id'),
  cosponsors: await query(pg, 'SELECT bill_id, bioguide_id, cosponsored_at::text, withdrawn_at::text, created_at FROM bill_cosponsors ORDER BY 1, 2'),
  routings: await query(pg, 'SELECT bill_id, committee_code, committee_name, subcommittee_code, subcommittee_name, chamber, referred_at::text, activity_type, created_at FROM bill_committee_routings ORDER BY 1, 2, 4 NULLS FIRST'),
})

describe('the first fill', () => {
  it('fills in what was missing and corrects what was wrong', async () => {
    await fill()
    expect(await billRow('119-hr-3625')).toMatchObject({
      sponsor_bioguide_id: 'C001132', sponsor_name: 'Rep. Crane, Elijah [R-AZ-2]', sponsor_party: 'R', sponsor_state: 'AZ', policy_area: 'International Affairs',
    })
    expect(await query(pg, `SELECT introduced_at::text FROM bills WHERE id = '119-hr-3625'`)).toEqual([{ introduced_at: '2025-05-29' }])
    expect(await cosponsorsOf('119-hr-3625')).toEqual([['G000596', '2025-09-03', null], ['G000603', '2025-06-03', null], ['H001099', '2026-01-27', null]])
    expect(await committeesOf('119-hr-3924')).toEqual([
      ['HSAG00', null, '2025-06-11', 'referred_to'],
      ['HSII00', null, '2025-06-11', 'markup'],
      ['HSII00', 'HSII10', '2025-12-04', 'discharged_from'],
      ['HSPW00', null, '2025-06-11', 'referred_to'],
      ['HSPW00', 'HSPW13', '2025-06-12', 'referred_to'],
      ['HSSY00', null, '2025-06-11', 'referred_to'],
    ])
    // A stub gives way to the real title, and a bill we never had is added.
    expect((await billRow('119-sjres-48')).title).toMatch(/^A joint resolution proposing an amendment/)
    expect(await billRow('119-s-5172')).toMatchObject({ title: 'Kidd’s Stuttering Act', source_url: 'https://www.congress.gov/bill/119th-congress/senate-bill/5172', legislative_stage: 'referred' })
  })

  it('never puts nothing in the place of a fact, and never touches a summary', async () => {
    await fill()
    // The files have no policy area for this bill yet.
    expect((await billRow('119-s-5957')).policy_area).toBe('Law')
    expect(await billRow('119-hr-3625')).toMatchObject({ summary: 'Our words', crs_summary: 'Their words' })
    expect(writes().flatMap((w) => w.rows).filter((r) => 'summary' in r || 'crs_summary' in r)).toEqual([])
  })

  it('keeps the stage we know when the last action says nothing about it', async () => {
    const silent = bill('committees').replace(/(<latestAction>\s*<actionDate>2026-05-14<\/actionDate>\s*<text>)[^<]*/, '$1Sponsor introductory remarks on measure.')
    expect(silent).not.toBe(bill('committees'))
    const list = listOf({ '119-hr-3924': ['Wildfire Risk Evaluation Act', 'Sponsor introductory remarks on measure.'] })
    await night(files({ hr: [silent, numbered(silent, 9000)] }), { list })
    expect((await billRow('119-hr-3924')).legislative_stage).toBe('committee')
    expect((await billRow('119-hr-9000')).legislative_stage).toBe('unknown')
  })

  it('keeps a good title when the file only has a stub', async () => {
    const stub = bill('committees').replace(/<title>Wildfire Risk Evaluation Act<\/title>/g, '<title>H.R. 3924</title>')
    await fill(files({ hr: [stub] }))
    await night(files({ hr: [stub] }), { list: listOf({ '119-hr-3924': ['H.R. 3924'] }) })
    expect((await billRow('119-hr-3924')).title).toBe('Wildfire Risk Evaluation Act')
  })

  it('gives a cosponsor who withdrew the day, and deletes nobody', async () => {
    const plan = await fill()
    // Z000001 is in our table and not in the official record.
    expect(await cosponsorsOf('119-sres-499')).toEqual([
      ['C001047', '2026-07-29', null], ['H000273', '2026-07-13', '2026-07-14'], ['M001242', '2026-07-14', null], ['Z000001', '2026-07-20', null],
    ])
    expect(plan.unlisted).toEqual({ bills: ['119-hr-6'], bill_cosponsors: ['119-sres-499 Z000001'], bill_committee_routings: [] })
    expect((await billRow('119-hr-6')).title).toBe('Reserved for the Speaker.')
    expect(new Set(writes().map((w) => w.method))).toEqual(new Set(['POST']))
  })

  it('leaves every other Congress alone', async () => {
    const others = async () => (await everything()).bills.filter((b) => !b.id.startsWith('119-'))
    const before = await others()
    await fill()
    expect(await others()).toEqual(before)
    expect(await cosponsorsOf('118-hr-3625')).toEqual([['G000603', '2023-06-01', null]])
    expect(writes().flatMap((w) => w.rows).filter((r) => !(r.id ?? r.bill_id ?? '119-').startsWith('119-'))).toEqual([])
    const { plan } = await look()
    plan.changes.bills.push({ row: { id: '118-hr-3625', title: 'x' }, was: null })
    await expect(writePlan(db, plan)).rejects.toThrow('nothing written: 118-hr-3625 is not a bill of Congress 119')
  })

  it('has nothing left to do afterwards', async () => {
    const plan = await fill()
    const after = await readStored(db, 119)
    expect(leftToDo(plan, after)).toBe(0)
    const again = (await look()).plan
    expect(again.changes).toEqual({ bills: [], bill_cosponsors: [], bill_committee_routings: [] })
    expect(again.same).toEqual({ bills: 6, bill_cosponsors: 13, bill_committee_routings: 11 })
  })

  // It is known by the new rows, so a run that broke off after them would never name it.
  it('writes down the subcommittees our glossary does not know, once, before their rows', async () => {
    await fill()
    expect(writes().map((w) => w.table)).toEqual(['etl_metadata', 'unknown_committee_codes', 'bills', 'bill_cosponsors', 'bill_committee_routings', 'etl_metadata'])
    await fill(files({ hr: [numbered(bill('committees'), 4000)] }))
    expect(await query(pg, 'SELECT committee_code, subcommittee_code, occurrence_count FROM unknown_committee_codes ORDER BY 1')).toEqual([
      { committee_code: 'HSII00', subcommittee_code: 'HSII10', occurrence_count: 1 },
      { committee_code: 'HSPW00', subcommittee_code: 'HSPW13', occurrence_count: 1 },
    ])
  })

  it('can be taken back', async () => {
    const before = await everything()
    await pg.exec(`INSERT INTO etl_metadata VALUES ('bill_dates_119', '{"119-hr-6": 1}')`)
    const { plan } = await look()
    const saved = JSON.parse(JSON.stringify(await undoFor(db, plan)))
    await writePlan(db, plan)
    expect(await everything()).not.toEqual(before)
    expect(Object.keys(await datesOf())).toHaveLength(7)
    await undo(db, saved)
    expect(await datesOf()).toEqual({ '119-hr-6': 1 })
    const after = await everything()
    // A bill that was missing stays.
    expect(after.bills.filter((b) => b.id === '119-s-5172')).toHaveLength(1)
    expect({ ...after, bills: after.bills.filter((b) => b.id !== '119-s-5172') }).toEqual(before)
  })

  it('says beforehand what it will do', async () => {
    const { plan, stored } = await look()
    const text = reportPlan(plan, stored)
    expect(text).toContain('Files of Congress 119: 6 bills (hr 2, s 2, hres 0, sres 1, hjres 0, sjres 1, hconres 0, sconres 0)')
    expect(text).toMatch(/bills: 6 stored\n +1  new\n +5  changed\n/)
    expect(text).toMatch(/ introduced_at: 2 filled in, 1 corrected \(119-hr-3625: 2025-06-03 -> 2025-05-29\)/)
    expect(text).toMatch(/ 1  not in the files, left as they are: 119-hr-6/)
    expect(text).toMatch(/ 1  not in the files, left as they are: 119-sres-499 Z000001/)
    expect(writes()).toEqual([])
  })
})

describe('reading what is stored', () => {
  it('reads past the thousand rows Supabase answers with, and only this Congress', async () => {
    await pg.exec(`
      INSERT INTO bills (id, title, source_url) SELECT '119-s-' || n, 'Bill ' || n, 'x' FROM generate_series(1, 1200) n;
      INSERT INTO bill_cosponsors SELECT '119-s-' || b, 'M' || lpad(m::text, 6, '0'), '2025-02-01' FROM generate_series(1, 30) b, generate_series(1, 90) m;`)
    const stored = await readStored(db, 119)
    expect(stored.bills.size).toBe(1206)
    expect(stored.bill_cosponsors.size).toBe(2702)
    expect(stored.bill_cosponsors.get('119-s-30 M000090')).toMatchObject({ cosponsored_at: '2025-02-01' })
  })
})

describe('a night', () => {
  it('writes what differs, and says which bills it has dealt with', async () => {
    await fill()
    sent.length = 0
    const signed = bill('ordinary').replace('<bioguideId>H001099</bioguideId>', '<bioguideId>H009999</bioguideId>')
    const { inFiles } = await night({ ...PUBLISHED, '119-hr': zipOf(signed, bill('committees')) })
    expect([...inFiles]).toEqual(['119-hr-3625', '119-hr-3924', '119-s-5957', '119-s-5172', '119-sres-499', '119-sjres-48'])
    expect(writes().map((w) => [w.method, w.table, w.rows])).toEqual([
      ['POST', 'bill_cosponsors', [{ bill_id: '119-hr-3625', bioguide_id: 'H009999', cosponsored_at: '2026-01-27', withdrawn_at: null }]],
    ])
  })

  // H.R. 1043 is Public Law 119-68. A committee filed its report 44 days after that, and the list says so. H.R. 766 is none:
  // <laws> has the number of S. 766 there.
  it('knows a law by its steps, whatever the last action says', async () => {
    const list = listOf({ '119-hr-3625': ['NED Act', 'By Senator Lee from Committee on Energy and Natural Resources filed written report.'], '119-hr-3924': ['Any Act', 'Referred to the House Committee on Energy and Commerce.'] })
    const signed = bill('ordinary').replace('<actions>', '<actions><item><text>Became Public Law No: 119-68.</text></item>')
    const mixedUp = bill('committees').replace('<introducedDate>', '<laws><item><type>Public Law</type><number>119-120</number></item></laws><introducedDate>')
    expect(signed).toContain('119-68')
    expect(mixedUp).toContain('119-120')
    await night(files({ hr: [signed, mixedUp] }), { list })
    expect([await billRow('119-hr-3625'), await billRow('119-hr-3924')].map((row) => row.legislative_stage)).toEqual(['enacted', 'referred'])
  })

  // On December 25, 2026 H.R. 5688 had another title in the files, and 36 bills an older stage.
  it('takes the title and the stage from Congress.gov\'s list, so an old file never puts back what was corrected', async () => {
    await fill()
    const list = listOf({ '119-hr-3625': ['Dalilah’s Law', 'Became Public Law No: 119-140.'], '119-hr-3924': ['Wildfire Risk Evaluation Act', 'Presented to President.'] })
    await night(PUBLISHED, { list })
    const corrected = { title: 'Dalilah’s Law', legislative_stage: 'enacted', sponsor_bioguide_id: 'C001132' }
    expect(await billRow('119-hr-3625')).toMatchObject(corrected)
    expect((await billRow('119-hr-3924')).legislative_stage).toBe('passed_both')
    // The same old files again, and the list without this bill, or no list at all.
    for (const today of [list, listOf({ '119-hr-3924': ['Wildfire Risk Evaluation Act', 'Presented to President.'] }), undefined]) {
      sent.length = 0
      await night(PUBLISHED, { list: today })
      expect(writes()).toEqual([])
    }
    expect(await billRow('119-hr-3625')).toMatchObject(corrected)
  })

  // H.R. 4935 got the right cosponsor, a senator signed S. 1383 a second time and withdrew, and H.R. 3426 went back to a
  // committee that had let it go. A file from before that would undo each of them.
  describe('with a record of a bill that is older than the one we read last', () => {
    const later = (...steps: [name: string, day: string][]) =>
      bill('ordinary').replace('<activities>', `<activities>${steps.map(([name, day]) => `<item><name>${name}</name><date>${day}T17:00:00Z</date></item>`).join('')}`)
    const wrongName = changedOn(bill('withdrawn').replace('<bioguideId>C001047<', '<bioguideId>C009999<'), '2026-08-01')
    const signedOnce = changedOn(bill('withdrawn'), '2026-08-01')
    const signedTwice = changedOn(bill('withdrawn')
      .replace('<sponsorshipDate>2026-07-13<', '<sponsorshipDate>2026-09-18<').replace('<sponsorshipWithdrawnDate>2026-07-14<', '<sponsorshipWithdrawnDate>2026-10-02<'), '2026-10-03')
    const letGo = changedOn(later(['Discharged From', '2025-11-19']), '2025-11-20')
    const sentAgain = changedOn(later(['Referred To', '2025-12-01'], ['Discharged From', '2025-11-19']), '2025-12-02')

    it.each([
      ['a corrected cosponsor', 'sres', wrongName, changedOn(bill('withdrawn'), '2026-08-02'), () => cosponsorsOf('119-sres-499'), ['C001047', '2026-07-29', null]],
      ['a second signature and withdrawal', 'sres', signedOnce, signedTwice, () => cosponsorsOf('119-sres-499'), ['H000273', '2026-09-18', '2026-10-02']],
      ['a second referral', 'hr', letGo, sentAgain, () => committeesOf('119-hr-3625'), ['HSFA00', null, '2025-05-29', 'referred_to']],
    ] as const)('keeps %s, writes nothing, and leaves the bill to the API', async (_what, type, older, newer, rows, right) => {
      expect(newer).not.toBe(older)
      await night(files({ [type]: [older] }))
      expect(await rows()).not.toContainEqual(right)
      await night(files({ [type]: [newer] }))
      const now = await rows()
      expect(now).toContainEqual(right)
      sent.length = 0
      const { inFiles: read } = await night(files({ [type]: [older] }))
      expect(await rows()).toEqual(now)
      expect(writes()).toEqual([])
      expect([...read]).toEqual([])
      expect(vi.mocked(logger.info).mock.calls.flat().join()).toContain('1 bills stay as they are, because the files have an older record of them than we do: 119-')
    })

    it('goes on with the other bills of that file', async () => {
      await fill()
      const { inFiles: read } = await night(files({ hr: [changedOn(bill('ordinary'), '2025-06-01'), changedOn(bill('committees').replace('>Emergency Management<', '>Public Lands and Natural Resources<'), '2026-12-24')] }))
      expect([...read]).toEqual(['119-hr-3924'])
      expect((await billRow('119-hr-3924')).policy_area).toBe('Public Lands and Natural Resources')
    })
  })

  it('follows a newer record, also when that takes back a withdrawal', async () => {
    await fill()
    await night(files({ sres: [changedOn(bill('withdrawn').replace(/<sponsorshipWithdrawnDate>.*?<\/sponsorshipWithdrawnDate>/, ''), '2026-12-24')] }))
    expect((await cosponsorsOf('119-sres-499'))[1]).toEqual(['H000273', '2026-07-13', null])
  })

  it('remembers how new each record was', async () => {
    await night(PUBLISHED, { dryRun: true })
    expect(await datesOf()).toEqual({})
    await night()
    // The newest record of each file is from the day the file was made, and can change again that day.
    expect(await datesOf()).toMatchObject({ '119-hr-3625': Date.parse('2026-01-28T09:05:39Z'), '119-hr-3924': Date.parse('2026-09-19T23:36:56Z') - 0.5 })
    // The same record says the same, and a later one may bring only a later date, or a text.
    await night(files({ hr: [textOn(bill('ordinary'), '2026-12-23'), changedOn(bill('committees'), '2026-12-24')] }))
    expect(await datesOf()).toMatchObject({ '119-hr-3625': Date.parse('2026-12-23T12:00:00Z'), '119-hr-3924': Date.parse('2026-12-24T12:00:00Z') - 0.5 })
  })

  // H.R. 8875 went from "Markup By" to "Reported By" between two days of files.
  it('goes on after a night that broke off, and never with an older record', async () => {
    const [older, newer] = [changedOn(bill('withdrawn').replace('<bioguideId>C001047<', '<bioguideId>C009999<'), '2026-08-01'), bill('withdrawn')]
    const broken = 'ALTER TABLE bill_committee_routings ADD CONSTRAINT broken CHECK (false) NOT VALID'
    await pg.exec(broken)
    await expect(night(files({ hr: [bill('committees')], sres: [newer] }))).rejects.toThrow('bill_committee_routings: ')
    const half = await cosponsorsOf('119-sres-499')
    expect(half).toContainEqual(['C001047', '2026-07-29', null])
    // Half a millisecond early, because not all of it is there.
    const recorded = Date.parse('2026-08-17T21:25:40Z')
    expect((await datesOf())['119-sres-499']).toBe(recorded - 0.5)
    await pg.exec('ALTER TABLE bill_committee_routings DROP CONSTRAINT broken')
    await night(files({ hr: [bill('committees')], sres: [older] }))
    expect(await cosponsorsOf('119-sres-499')).toEqual(half)
    expect(await committeesOf('119-hr-3924')).toHaveLength(6)
    const next = numbered(changedOn(bill('withdrawn'), '2026-08-18'), 500)
    expect([...(await night(files({ sres: [newer, next] }))).inFiles]).toEqual(['119-sres-499', '119-sres-500'])
    expect((await datesOf())['119-sres-499']).toBe(recorded)
  })

  it('says only that it read a bill in part when the dates cannot be saved at the end', async () => {
    const { plan } = await look()
    const { from } = db
    let saved = 0
    const failing = vi.spyOn(db, 'from').mockImplementation((table: string) => {
      const real = from.call(db, table) as any
      return table === 'etl_metadata' ? { select: real.select.bind(real), upsert: (...args: any[]) => (saved++ ? Promise.resolve({ error: { message: 'down' } }) : real.upsert(...args)) } as any : real
    })
    await writePlan(db, plan)
    failing.mockRestore()
    expect(vi.mocked(logger.warn).mock.calls.flat().join()).toContain('Bill files: etl_metadata: down')
    expect(leftToDo((await look()).plan, await readStored(db, 119))).toBe(0)
    expect((await datesOf())['119-sres-499'] % 1).toBe(0.5)
  })

  it('writes nothing when it cannot remember how new the records are', async () => {
    await pg.exec('ALTER TABLE etl_metadata ADD CONSTRAINT broken CHECK (false)')
    const before = await everything()
    await expect(night()).rejects.toThrow('etl_metadata: ')
    expect(await everything()).toEqual(before)
  })

  it('knows how new a bill is that came over the API', async () => {
    await rememberDates(db, 119, new Map([['119-hr-3625', Date.parse('2026-12-24T12:00:00Z')]]))
    expect([...(await night(files({ hr: [bill('ordinary')] }))).inFiles]).toEqual([])
    expect(await cosponsorsOf('119-hr-3625')).toEqual([])
    // An older date never takes the place of a newer one.
    await rememberDates(db, 119, new Map([['119-hr-3625', 5], ['119-hr-1', 7]]))
    expect(await datesOf()).toEqual({ '119-hr-3625': Date.parse('2026-12-24T12:00:00Z'), '119-hr-1': 7 })
    // Read in part, then an older record, and then the same one whole.
    await rememberDates(db, 119, new Map([['119-hr-2', 20]]), { part: true })
    await rememberDates(db, 119, new Map([['119-hr-2', 12]]))
    expect((await datesOf())['119-hr-2']).toBe(19.5)
    await rememberDates(db, 119, new Map([['119-hr-2', 20]]))
    expect((await datesOf())['119-hr-2']).toBe(20)
    // Of the Congresses before, nobody keeps these facts.
    await rememberDates(db, 118, new Map([['118-hr-3625', 7]]))
    expect(await datesOf(118)).toEqual({})
  })

  it('writes nothing when nothing changed, and nothing in a dry run', async () => {
    await night(PUBLISHED, { dryRun: true })
    expect(writes()).toEqual([])
    await fill()
    sent.length = 0
    await night()
    expect(writes()).toEqual([])
  })

  it('writes nothing at all when a file is missing, cut off, or of another Congress', async () => {
    const { '119-sconres': _, ...seven } = PUBLISHED
    await expect(night(seven)).rejects.toThrow('nothing written: BILLSTATUS-119-sconres.zip is not there')
    await expect(night({ ...PUBLISHED, '119-sconres': zipOf(bill('ordinary')).subarray(0, 900) })).rejects.toThrow('BILLSTATUS-119-sconres.zip: the file is cut off, or no zip')
    await expect(night({ ...PUBLISHED, '119-sjres': zipOf(bill('jointResolution').replace('<congress>119<', '<congress>118<')) })).rejects.toThrow('BILLSTATUS-119-sjres.zip: BILLSTATUS-1.xml: it holds a bill of "118 sjres", not of "119 sjres"')
    expect(writes()).toEqual([])
  })

  it('writes nothing when a file holds far fewer bills than we know', async () => {
    await pg.exec(`INSERT INTO bills (id, title, source_url, introduced_at) SELECT '119-hres-' || n, 'Resolution ' || n, 'x', CASE WHEN n <= 40 THEN DATE '2025-03-01' ELSE DATE '2026-12-20' END FROM generate_series(1, 60) n`)
    const resolutions = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => numbered(bill('ordinary').replace('<type>HR<', '<type>HRES<'), from + i))
    await expect(night(files({ hres: resolutions(1, 29) }))).rejects.toThrow('nothing written: BILLSTATUS-119-hres.zip holds 29 bills and lacks 11 of the 40 we have had for two weeks or more')
    expect(writes()).toEqual([])
    // Ten may be missing, and bills of the last days are not expected yet.
    const plan = (await look(files({ hres: resolutions(1, 30) }))).plan
    expect(reasonToStop(plan, await readStored(db, 119), { nightly: false, now: CHRISTMAS })).toBeNull()
  })

  it('stops for the time limit before the next file, with nothing written', async () => {
    await expect(night(PUBLISHED, { deadline: Date.now() - 1 })).rejects.toThrow('the time for this step was over before the file of hr')
    expect(writes()).toEqual([])
  })
})

// Congress corrects its record: on December 18, 2025 a member signed H.R. 4935 and was entered under another member's
// name. In December 2026 we still had 3 such cosponsors, and 24 committees that only held a hearing on a bill.
describe('what Congress has taken off a bill', () => {
  /** What Congress.gov answers about these bills the same night: the record the files have, read whole, unless said otherwise. */
  const answer = (missing: Awaited<ReturnType<typeof night>>['missing'], { cosponsors = [], routings = [], date = (inFiles) => inFiles }: { cosponsors?: object[]; routings?: object[]; date?: (inFiles: number) => number } = {}) =>
    takeOut(db, missing, { bill_cosponsors: cosponsors, bill_committee_routings: routings }, new Map(missing.map(({ row, updated }) => [row.bill_id!, date(updated)])))
  const GONE = [
    { table: 'bill_cosponsors', updated: Date.parse('2026-08-17T21:25:40Z'), row: { bill_id: '119-sres-499', bioguide_id: 'Z000001', cosponsored_at: '2026-07-20', withdrawn_at: null } },
    { table: 'bill_committee_routings', updated: Date.parse('2026-09-19T23:36:56Z'), row: { bill_id: '119-hr-3924', committee_code: 'SSEG00', committee_name: 'Energy and Natural Resources Committee', subcommittee_code: 'SSEG03', subcommittee_name: 'National Parks Subcommittee', chamber: 'Senate', referred_at: '2025-07-01', activity_type: 'referred_to' } },
    { table: 'bill_committee_routings', updated: Date.parse('2026-09-19T23:36:56Z'), row: { bill_id: '119-hr-3924', committee_code: 'SSEG00', committee_name: 'Energy and Natural Resources Committee', subcommittee_code: null, subcommittee_name: null, chamber: 'Senate', referred_at: '2025-07-01', activity_type: 'referred_to' } },
  ]
  const stored = async () => [...await cosponsorsOf('119-sres-499'), ...await committeesOf('119-hr-3924')].map(([code, sub]) => (/^SS/.test(code as string) ? `${code} ${sub ?? ''}`.trim() : code))
  let before: Awaited<ReturnType<typeof stored>>
  beforeEach(async () => {
    await fill()
    await pg.exec(`INSERT INTO bill_committee_routings (bill_id, committee_code, committee_name, subcommittee_code, subcommittee_name, chamber, referred_at, activity_type) VALUES
      ('119-hr-3924', 'SSEG00', 'Energy and Natural Resources Committee', NULL, NULL, 'Senate', '2025-07-01', 'referred_to'),
      ('119-hr-3924', 'SSEG00', 'Energy and Natural Resources Committee', 'SSEG03', 'National Parks Subcommittee', 'Senate', '2025-07-01', 'referred_to')`)
    before = await stored()
    sent.length = 0
  })

  it('goes when neither the files nor Congress.gov have it, and the log has the whole row', async () => {
    const { missing } = await night()
    expect(missing).toEqual(GONE)
    expect(writes()).toEqual([])
    await answer(missing)
    expect(await stored()).toEqual(before.filter((row) => !['Z000001', 'SSEG00', 'SSEG00 SSEG03'].includes(row as string)))
    expect(before).toHaveLength((await stored()).length + 3)
    const taken = vi.mocked(logger.info).mock.calls.flat().map((line) => /^Taking out of (\w+), because Congress's record does not have it any more: (.*)$/.exec(line)).filter(Boolean)
    expect(taken.map((match) => ({ table: match![1], row: JSON.parse(match![2]) }))).toEqual(GONE.map(({ table, row }) => ({ table, row })))
    expect((await night()).missing).toEqual([])
  })

  it('stays when Congress.gov has it: a file can lack something', async () => {
    const { missing } = await night()
    await answer(missing, { cosponsors: [GONE[0].row], routings: [GONE[2].row] })
    expect(await stored()).toEqual(before.filter((row) => row !== 'SSEG00 SSEG03'))
  })

  // A referral that comes out between two requests of one night is stored with the date of the record before it.
  it('stays when Congress.gov did not answer, or not with the whole record, or with another one than the files have', async () => {
    const { missing } = await night()
    await takeOut(db, missing, { bill_cosponsors: [], bill_committee_routings: [] }, new Map())
    for (const other of [-0.5, 1000, -1000]) await answer(missing, { date: (inFiles) => inFiles + other })
    expect(writes()).toEqual([])
    expect(await stored()).toEqual(before)
  })

  it('is not asked about when our rows come from a newer record than the files', async () => {
    await rememberDates(db, 119, new Map([['119-sres-499', Date.parse('2026-12-24T10:00:00Z')], ['119-hr-3924', Date.parse('2026-12-24T10:00:00Z')]]))
    expect((await night()).missing).toEqual([])
  })

  // Congress.gov has a bill before the files do, most of all in the first days of a Congress.
  it('is not asked about when the files do not have the bill, or not whole, or not in a form we can read', async () => {
    expect((await night({ ...PUBLISHED, '119-hr': zipOf(bill('ordinary')), '119-sres': zipOf() })).missing).toEqual([])
    const newer = changedOn(bill('committees'), '2026-12-24')
    for (const [record, others] of [[newer, 2], [newer.replace(/<systemCode>[^<]*<\/systemCode>/, ''), 0], [newer.replace('</committees>', ''), 0]] as const) {
      expect((await night({ ...PUBLISHED, '119-hr': zipOf(bill('ordinary'), record) }, { dryRun: true })).missing).toHaveLength(1 + others)
    }
    expect(vi.mocked(logger.warn).mock.calls.flat().join()).toContain('cannot be read')
  })

  it('stays when the files lack more than fifty at once: then they are wrong', async () => {
    const more = (n: number) => pg.exec(`INSERT INTO bill_cosponsors SELECT '119-hr-3924', 'Y' || lpad(n::text, 6, '0'), '2025-08-01' FROM generate_series(1, ${n}) n`)
    await more(47)
    expect((await night()).missing).toHaveLength(50)
    await pg.exec(`INSERT INTO bill_cosponsors VALUES ('119-hr-3924', 'Y000048', '2025-08-01')`)
    expect((await night()).missing).toEqual([])
    expect(vi.mocked(logger.warn).mock.calls.flat().at(-1)).toMatch(/^Bill files: 51 cosponsors and committees we have are not in the files\. That is too many to be right, so all of them stay: 119-hr-3924 Y000001, /)
  })
})

describe('the brakes', () => {
  const nothing: Stored = { dates: new Map(), bills: new Map(), bill_cosponsors: new Map(), bill_committee_routings: new Map() }
  const planOf = (changes: Partial<Plan['changes']>, congress = 119): Plan => ({
    congress, files: new Map(TYPES.map((t) => [t as any, 1])), changes: { bills: [], bill_cosponsors: [], bill_committee_routings: [], ...changes },
    same: { bills: 0, bill_cosponsors: 0, bill_committee_routings: 0 }, unlisted: { bills: [], bill_cosponsors: [], bill_committee_routings: [] },
    unreadable: [], read: new Set(), older: new Set(), dates: new Map(),
  })
  const times = <T>(n: number, value: T) => Array<T>(n).fill(value)
  const added = { row: {}, was: null }
  const stop = (plan: Plan, nightly: boolean, now = CHRISTMAS) => reasonToStop(plan, nothing, { nightly, now })

  it.each([['bills', 5_000], ['bill_cosponsors', 10_000], ['bill_committee_routings', 2_000]] as const)('stop a night that would write far more %s than usual, and let the first fill do it by hand', (table, most) => {
    expect(stop(planOf({ [table]: times(most, added) }), true)).toBeNull()
    expect(stop(planOf({ [table]: times(most + 1, added) }), true)).toMatch(new RegExp(`it would write ${most + 1} rows of ${table} in one night.*needs a look first`))
    expect(stop(planOf({ [table]: times(most * 20, added) }), false)).toBeNull()
  })

  it('stop a file that gives many bills another sponsor, also by hand', () => {
    const other = { row: { sponsor_bioguide_id: 'A000001' }, was: { sponsor_bioguide_id: 'B000001' } }
    expect(stop(planOf({ bills: times(25, other) }), true)).toBeNull()
    expect(stop(planOf({ bills: times(26, other) }), true)).toBe('it would give 26 bills another sponsor')
    expect(stop(planOf({ bills: times(26, other) }), false)).toBe('it would give 26 bills another sponsor')
    // Filling in a sponsor is no correction.
    expect(stop(planOf({ bills: times(4_000, { ...other, was: { sponsor_bioguide_id: null } }) }), true)).toBeNull()
  })

  it('want a look before many bills get another day of introduction', () => {
    const other = { row: { introduced_at: '2025-01-03' }, was: { introduced_at: '2025-02-03' } }
    expect(stop(planOf({ bills: times(26, other) }), true)).toMatch(/^it would give 26 bills another day of introduction; that needs a look first/)
    expect(stop(planOf({ bills: times(2_776, other) }), false)).toBeNull()
  })

  it('expect much and miss nothing in the first two months of a Congress, and only then', () => {
    const start = { ...planOf({ bill_cosponsors: times(12_000, added) }, 120), files: new Map() }
    expect(stop(start, true, new Date('2027-03-03T06:00:00Z'))).toBeNull()
    expect(stop(start, true, new Date('2027-03-05T06:00:00Z'))).toBe('BILLSTATUS-120-hr.zip is not there')
  })
})

describe('January 2027', () => {
  const JANUARY_4 = new Date('2027-01-04T06:00:00Z')
  const ofCongress120 = (xml: string) => xml.replace('<congress>119</congress>', '<congress>120</congress>')

  it('a Congress without files is no error, and the one before stays as it is', async () => {
    const before = await everything()
    const { inFiles: read } = await syncBillFacts(db, { congress: 120, now: JANUARY_4, fetchFile: govinfo(PUBLISHED) })
    expect(read.size).toBe(0)
    expect(writes()).toEqual([])
    expect(await everything()).toEqual(before)
    expect(vi.mocked(logger.info).mock.calls.flat()).toContain('Bill files: Congress 120 has no file yet for hr, s, hres, sres, hjres, sjres, hconres, sconres')
  })

  it('the first small files count', async () => {
    // Two bills came over the API before there was a file. One is in it by now.
    await pg.exec(`INSERT INTO bills (id, title, source_url, introduced_at) SELECT '120-hr-' || n, 'Bill ' || n, 'x', DATE '2027-01-03' FROM generate_series(1, 400) n`)
    const { inFiles: read } = await syncBillFacts(db, {
      congress: 120, now: new Date('2027-01-20T06:00:00Z'),
      fetchFile: govinfo({ ...PUBLISHED, '120-hr': zipOf(numbered(ofCongress120(bill('ordinary')), 7), ofCongress120(bill('committees'))) }),
    })
    expect([...read]).toEqual(['120-hr-7', '120-hr-3924'])
    expect(await billRow('120-hr-7')).toMatchObject({ sponsor_bioguide_id: 'C001132' })
    expect(await billRow('120-hr-3924')).toMatchObject({ title: 'Wildfire Risk Evaluation Act' })
    expect(await query(pg, `SELECT count(*)::int AS n FROM bills WHERE id LIKE '120-%'`)).toEqual([{ n: 401 }])
    expect((await billRow('119-hr-3625')).sponsor_bioguide_id).toBeNull()
  })
})

// A server of Congress.gov that is behind has the list from before somebody withdrew. Its counts then differ from the record's. Or an answer lacks a day.
it('takes nothing back for what a list that is not whole does not have', async () => {
  await fill()
  const before = await cosponsorsOf('119-sres-499')
  const [who, signed, withdrawn] = before.find(([, , day]) => day)!
  const load = (isWhole: boolean, ...items: Array<[id: string, signed?: string, withdrawn?: string]>) =>
    upsertBillCosponsors(db, cosponsorRows('119-sres-499', items.map(([bioguideId, sponsorshipDate, sponsorshipWithdrawnDate]) => ({ bioguideId, sponsorshipDate, sponsorshipWithdrawnDate })), isWhole))
  const now = async (id = who) => (await cosponsorsOf('119-sres-499')).find(([each]) => each === id)
  await load(false, [who, signed], ['Z000998', '2026-12-01'], ['Z000999', '2026-12-01', '2026-12-20'])
  expect([await now(), await now('Z000998'), await now('Z000999')]).toEqual([[who, signed, withdrawn], ['Z000998', '2026-12-01', null], ['Z000999', '2026-12-01', '2026-12-20']])
  // H.R. 9336: two withdrew on one day, and the answer had only one of them.
  await load(false, ['Z000998', '2026-12-01', '2026-12-21'])
  expect(await now('Z000998')).toEqual(['Z000998', '2026-12-01', '2026-12-21'])
  await load(true, ['Z000998', '2026-12-01'])
  await load(false, [who, undefined, withdrawn], ['Z000998'])
  expect([await now(), await now('Z000998')]).toEqual([[who, signed, withdrawn], ['Z000998', '2026-12-01', null]])
  // Who is in it twice signed on again, and can have withdrawn again.
  for (const again of [[[who, signed, withdrawn], [who, '2026-12-22']], [[who, '2026-12-22'], [who, signed, withdrawn]], [[who, signed, withdrawn], [who]]] as any[]) {
    await load(false, ...again)
    expect(await now()).toEqual([who, signed, withdrawn])
  }
  // A whole list counts as it is.
  await load(true, [who, '2026-12-22'], [who, signed, withdrawn])
  expect(await now()).toEqual([who, '2026-12-22', null])
  await load(true, [who, signed])
  expect(await now()).toEqual([who, signed, null])
})

// Congress lists the steps newest first. S.Con.Res. 22 went to a committee and was discharged eleven seconds later.
it('says of a committee what its entry says; the rest stays as it is stored, and is as the old import had it where nothing is', async () => {
  await fill()
  const sent = { name: 'Referred To', date: '2026-12-01T14:05:00Z' }, markup = { name: 'Markup By', date: '2026-12-08T15:00:00Z' }, reported = { name: 'Reported By', date: '2026-12-10T15:00:00Z' }
  const load = (code: string, entry: CommitteeItem) => upsertBillCommitteeRoutings(db, committeeRoutings('119-hr-3924', [{ systemCode: code, name: 'Agriculture', chamber: 'House', ...entry }]))
  const now = async (code: string) => (await committeesOf('119-hr-3924')).filter(([each]) => each === code).map((row) => row.slice(2))
  /** What the entry makes of a stored [2026-12-01, markup], and what of nothing. */
  const lacking: Array<[entry: CommitteeItem, stored: [string, string], fresh: [string | null, string]]> = [
    [{ activities: [{ name: 'Reported By' }, markup, sent] }, ['2026-12-01', 'reported_by'], ['2026-12-01', 'reported_by']],
    [{ activities: [reported, markup, { name: 'Referred To' }] }, ['2026-12-01', 'reported_by'], ['2026-12-10', 'reported_by']],
    [{ activities: [{ date: reported.date }, sent] }, ['2026-12-01', 'markup'], ['2026-12-01', 'referred_to']],
    [{ activities: [reported, markup, { date: sent.date }] }, ['2026-12-01', 'reported_by'], ['2026-12-01', 'reported_by']],
    [{ activities: [{ ...sent, date: '2026-12-12T15:00:00Z' }, reported, { date: sent.date }] }, ['2026-12-01', 'referred_to'], ['2026-12-12', 'referred_to']],
    [{ activities: [{ date: '2026-12-02T15:00:00Z' }] }, ['2026-12-02', 'markup'], ['2026-12-02', 'referred_to']],
    [{ activities: [{ date: '2026-12-05T15:00:00Z' }, { name: 'Hearings By', date: '2026-11-20T15:00:00Z' }] }, ['2026-12-01', 'markup'], ['2026-12-05', 'referred_to']],
    [{ activities: undefined }, ['2026-12-01', 'markup'], [null, 'referred_to']],
    [{ activities: null as any }, ['2026-12-01', 'markup'], [null, 'referred_to']],
    [{ activities: [reported, markup, sent], chamber: undefined, name: undefined }, ['2026-12-01', 'reported_by'], ['2026-12-01', 'reported_by']],
  ]
  for (const [i, [entry, stored, fresh]] of lacking.entries()) {
    await load(`HSBB0${i}`, { activities: [markup, sent] })
    for (const _night of [1, 2]) {
      await load(`HSAA0${i}`, entry)
      await load(`HSBB0${i}`, entry)
      expect([await now(`HSAA0${i}`), await now(`HSBB0${i}`)]).toEqual([[fresh], [stored]])
    }
    await load(`HSAA0${i}`, { activities: [reported, markup, sent] })
    expect(await now(`HSAA0${i}`)).toEqual([['2026-12-01', 'reported_by']])
  }
  expect(await query(pg, `SELECT count(*)::int AS n FROM bill_committee_routings WHERE committee_code LIKE 'HSBB%' AND committee_name = 'Agriculture' AND chamber = 'House'`)).toEqual([{ n: lacking.length }])
})

// Senator Warnock signed S. 1383 twice and withdrew twice. Here it is a senator of another resolution.
it('takes no old signature for the last one when a file lacks the day of the last one', async () => {
  const again = '<item><bioguideId>H000273</bioguideId><sponsorshipDate>2026-08-03</sponsorshipDate><sponsorshipWithdrawnDate>2026-08-05</sponsorshipWithdrawnDate></item>'
  const twice = bill('withdrawn').replace('</cosponsors>', `${again}</cosponsors>`), damaged = twice.replace('<sponsorshipDate>2026-08-03</sponsorshipDate>', '')
  // The newest record in a file counts as read in part anyway, so there is a newer one here.
  const published = (xml: string) => ({ ...PUBLISHED, '119-sres': zipOf(xml, numbered(bill('withdrawn'), 500).replaceAll('2026-08-17', '2026-08-19')) })
  const now = async () => [(await cosponsorsOf('119-sres-499')).find(([id]) => id === 'H000273'), Number.isInteger((await datesOf())['119-sres-499'])]
  await fill(published(damaged))
  expect(await now()).toEqual([['H000273', '2026-07-13', null], false]) // as it was stored
  await fill(published(twice))
  expect(await now()).toEqual([['H000273', '2026-08-03', '2026-08-05'], true])
  const right = await everything()
  await fill(published(damaged))
  expect([await everything(), await now()]).toEqual([right, [['H000273', '2026-08-03', '2026-08-05'], true]])
})

// S. 282 with its newest step without the words "Reported By". Its committee has a subcommittee.
it('does the same with a damaged record in a file, and leaves the bill to the API', async () => {
  const damaged = (which: 'committees' | 'ordinary', lost: RegExp) => bill(which).replace(lost, '$1')
  const published = { ...PUBLISHED, '119-hr': zipOf(
    damaged('ordinary', /(<systemCode>hsfa00[^]*?)<activities>[^]*?<\/activities>/),
    damaged('committees', /(<systemCode>hsii00[^]*?<\/subcommittees>\s*<activities>\s*<item>\s*)<name>Markup By<\/name>/),
  ) }
  const now = async () => [await committeesOf('119-hr-3625'), (await committeesOf('119-hr-3924')).filter(([code, sub]) => code === 'HSII00' && !sub)]
  const right = [[['HSFA00', null, '2025-05-29', 'referred_to']], [['HSII00', null, '2025-06-11', 'markup']]]
  await fill(published)
  expect(await now()).toEqual([[['HSFA00', null, null, 'referred_to']], [['HSII00', null, '2025-06-11', null]]])
  // The newest record in a file counts as read in part anyway. That is the other one.
  const isRead = async () => Number.isInteger((await datesOf())['119-hr-3625'])
  expect(await isRead()).toBe(false)
  await fill()
  expect([await now(), await isRead()]).toEqual([right, true])
  await fill(published)
  expect([await now(), await isRead()]).toEqual([right, true])
})

// etl/backfillBills.ts wrote bills in its own way until December 2026. It asks only for what changed,
// so a bill it writes can have nothing but the title and the stage of Congress.gov's list.
describe('loading a Congress by hand', () => {
  const known = Date.parse('2026-12-20T08:00:00Z')
  const list = [['3625', 'NED Act', '2026-12-20'], ['3924', 'Wildfire Act', '2026-12-20'], ['9999', 'New Act', '2026-12-24']]
    .map(([number, title, updateDate]) => ({ congress: 119, type: 'HR', number, title, updateDate, latestAction: { text: 'Placed on the Union Calendar.' } }))
  const detail = { ...list[2], introducedDate: '2026-12-23', updateDate: '2026-12-24T09:00:00Z', sponsors: [{ bioguideId: 'A000375', fullName: 'Rep. Arrington', party: 'R', state: 'TX' }] }
  const byHand = (client = db) => backfillOneType(client, { congressApiKey: 'k' } as never, 119, 'hr', { maxDetailCalls: 10, includeCommittees: false, includeCosponsors: false })
  const asked = vi.fn(async (input: URL | string) => Response.json(new URL(String(input)).pathname.endsWith('/hr') ? { bills: list } : { bill: detail }))
  beforeEach(async () => {
    await fill()
    await rememberDates(db, 119, new Map([['119-hr-3625', known], ['119-hr-3924', known]]))
    asked.mockClear()
    vi.stubGlobal('fetch', asked)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('keeps the sponsor and the policy area of a bill it did not ask for', async () => {
    const before = await billRow('119-hr-3625')
    expect(before.sponsor_bioguide_id).toBeTruthy()
    expect(await byHand()).toBe(3)
    expect(asked).toHaveBeenCalledTimes(2)
    expect(await billRow('119-hr-9999')).toMatchObject({ title: 'New Act', sponsor_bioguide_id: 'A000375' })
    expect(await billRow('119-hr-3625')).toEqual({ ...before, title: 'NED Act', legislative_stage: expect.any(String), updated_at: expect.anything() })
  })

  it('changes no bill, and says so, when it cannot read the ones that are here', async () => {
    const before = (await everything()).bills
    const offline = createClient('http://database.test', 'key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: async (input, init) =>
      /\/bills\?/.test(String(input)) && (init?.method ?? 'GET') === 'GET' ? Response.json({ message: 'offline' }, { status: 503 }) : postgrest(pg, sent)(input, init) } })
    await expect(byHand(offline)).rejects.toThrow(/Load errors for 119 hr: Bills read error .*offline/)
    expect((await everything()).bills.filter((b) => b.id !== '119-hr-9999')).toEqual(before)
  })
})
