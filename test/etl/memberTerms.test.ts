// @vitest-environment node
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { changesIn, planForDatabase, planTerms, readList, readTerms, reasonToStop, reportPlan, syncMemberTerms, UNDO_SQL, type ListMember, type TermRow } from '../../etl/memberTerms'
import type { PGlite } from '@electric-sql/pglite'
import { seeded, startPostgres, type TestDatabase } from './termsDatabase'

// Until December 2026 every row of member_congress_terms began on the first day
// of its Congress and none had an end, so the site showed Lindsey Graham and
// Jon Husted as sitting senators, with a button to write to them.

const real = JSON.parse(readFileSync(new URL('../fixtures/memberTerms.json', import.meta.url), 'utf8'))
const firstDay = (congress: number) => `${1789 + (congress - 1) * 2}-01-03`
const LIST = 'congress_legislators'
const STORED: TermRow[] = real.stored.map(([bioguide_id, congress, chamber, state, district, party, source]: any[]) =>
  ({ bioguide_id, congress, term_start: firstDay(congress), chamber, state, district, party, term_end: null, source }))
const CHRISTMAS = new Date('2026-12-25T15:00:00Z')

// The two files as published, filled up to a believable length with entries
// that have no id yet, which the import passes over.
const nobody = { id: {}, name: {}, terms: [] }
const PUBLISHED = '2026-12-22T20:34:56.000Z'
const from = (day: string) => ({ headers: { 'last-modified': new Date(day).toUTCString() } })
const published = (sitting = real.sitting, former = real.former, day = PUBLISHED): typeof fetch => (async (url: any) =>
  Response.json(String(url).endsWith('legislators-current.json') ? [...sitting, ...Array(500).fill(nobody)] : [...former, ...Array(12_000).fill(nobody)], from(day))) as any

const person = (id: string, terms: any[], sitting = true): ListMember => ({
  id, name: id, sitting,
  terms: terms.map(([chamber, start, end, state = 'OH', district = chamber === 'house' ? '3' : null, party = 'Democrat']: any) => ({ chamber, start, end, state, district, party })),
})
const row = (bioguide_id: string, congress: number, over: Partial<TermRow> = {}): TermRow =>
  ({ bioguide_id, congress, chamber: 'house', state: 'OH', district: '3', party: 'D', term_start: firstDay(congress), term_end: null, source: `congress_gov+${LIST}`, ...over })

const withoutTime = (rows: any[]) => rows.map(({ updated_at, created_at, ...rest }) => rest)
const writes = (d: TestDatabase) => d.sent.filter((s) => !s.startsWith('GET'))
let postgres: PGlite
beforeAll(async () => { postgres = await startPostgres() }, 60_000)

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })
afterAll(() => postgres.close())
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}) })

describe('member terms on a real Postgres with our own trigger', { timeout: 60_000 }, () => {
  let d: TestDatabase
  const start = async (terms: TermRow[], politicians: any[] = real.politicians) => { d = await seeded(postgres, { terms, politicians }); return d }
  const termsOf = async (id: string) => (await d.rows('member_congress_terms')).filter((r) => r.bioguide_id === id)
    .sort((a, b) => a.term_start.localeCompare(b.term_start))
    .map((r) => [r.congress, r.chamber, r.term_start, r.term_end])
  const fill = async (now = CHRISTMAS, list = published()) => {
    const { people, published: day } = await readList(list)
    const plan = planTerms(people, await readTerms(d.db, 1), 93, now)
    expect(reasonToStop(plan, { nightly: false, now })).toBeNull()
    // What the file of the first fill does.
    if (changesIn(plan)) expect((await postgres.query('SELECT write_member_terms($1::jsonb) AS n', [JSON.stringify(planForDatabase(plan, day))])).rows).toEqual([{ n: changesIn(plan) }])
    return plan
  }
  const stored = () => d.rows('member_congress_terms')

  it('fills in when everybody started and left, and leaves `politicians` as it was', async () => {
    await start(STORED)
    const before = await d.rows('politicians')
    const plan = await fill()

    // Left in mid-Congress.
    expect((await termsOf('G000359')).slice(-2)).toEqual([[118, 'senate', '2023-01-03', '2025-01-03'], [119, 'senate', '2025-01-03', '2026-07-11']])
    // Joined and left inside one Congress.
    expect(await termsOf('H001104')).toEqual([[119, 'senate', '2025-01-21', '2026-12-15']])
    expect(await termsOf('A000383')).toEqual([[119, 'senate', '2026-03-24', '2026-11-30']])
    // Came back after two years: a new row, and the old ones are closed.
    expect((await termsOf('B000944')).slice(-2)).toEqual([[118, 'senate', '2023-01-03', '2025-01-03'], [119, 'senate', '2026-12-15', null]])
    // From the House to the Senate inside one Congress: two rows.
    expect((await termsOf('H001082')).slice(-2)).toEqual([[119, 'house', '2025-01-03', '2026-11-30'], [119, 'senate', '2026-11-30', null]])
    expect((await termsOf('M000133')).filter(([congress]) => congress === 113)).toEqual([[113, 'house', '2013-01-03', '2013-07-15'], [113, 'senate', '2013-07-16', '2015-01-03']])
    // Sworn in this year, and had no row at all.
    expect(await termsOf('G000608')).toEqual([[119, 'senate', '2026-07-14', null]])
    // A delegate who serves. Two terms the list splits with a day between them are one stretch.
    expect((await termsOf('N000147')).slice(-2)).toEqual([[118, 'house', '2023-01-03', '2025-01-03'], [119, 'house', '2025-01-03', null]])
    expect(await termsOf('M001244')).toEqual([[119, 'senate', '2025-01-21', null]])
    // First days the list has wrong.
    expect([(await termsOf('M000133'))[0], (await termsOf('M001153'))[0], (await termsOf('C001055'))[0]]).toEqual([
      [94, 'house', '1976-11-02', '1977-01-03'], [107, 'senate', '2002-12-20', '2003-01-03'], [107, 'house', '2002-11-30', '2003-01-03'],
    ])

    // A row the list does not know keeps everything: Matt Gaetz never took his seat in the 119th.
    expect(plan.unknown.map((r) => `${r.bioguide_id} ${r.congress}`)).toEqual(['G000578 119'])
    expect((await d.rows('member_congress_terms')).find((r) => r.bioguide_id === 'G000578' && r.congress === 119))
      .toMatchObject({ term_start: '2025-01-03', term_end: null, source: 'p0_seed_from_politicians' })
    // Every other row says who stands behind it, and none says why somebody left.
    const rows = await d.rows('member_congress_terms')
    expect(rows.filter((r) => !r.source.includes(LIST))).toHaveLength(1)
    expect(rows.every((r) => r.reason_for_end === null)).toBe(true)
    expect(rows).toHaveLength(STORED.length + plan.added.length)

    expect(withoutTime(await d.rows('politicians'))).toEqual(withoutTime(before))
    expect(writes(d)).toEqual([])
  })

  it('changes nothing the second time, by hand or at night', async () => {
    await start(STORED)
    await fill()
    const after = await d.rows('member_congress_terms')
    d.sent.length = 0
    expect(changesIn(await fill())).toBe(0)
    expect(changesIn((await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: published() }))!)).toBe(0)
    expect(writes(d)).toEqual([])
    expect(await d.rows('member_congress_terms')).toEqual(after)
  })

  it('writes nothing at night until the first fill has run', async () => {
    await start(STORED)
    const list = vi.fn(published())
    expect(await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: list })).toBeNull()
    expect(writes(d)).toEqual([])
    expect(list).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('the first fill has not run yet'))
  })

  it('follows the list at night: joined, left, corrected, taken back', async () => {
    const politicians = ['J000001', 'L000001', 'S000001', 'R000001', 'W000001', 'H000001'].map((id) => ({ id, name: id, chamber: 'house', state: 'OH', district: null, party: 'Democrat', photo_url: null }))
    await start([
      row('L000001', 119), // left
      row('S000001', 119), // the list corrected the start
      row('R000001', 119, { term_end: '2026-02-01' }), // the list says they did not leave after all
      row('W000001', 119, { source: LIST }), // the list took the entry back
      row('H000001', 119), // moved to the Senate
    ], politicians)
    const entry = ({ id, terms }: ListMember) => ({ id: { bioguide: id }, name: { official_full: id }, terms: terms.map((t) => ({ type: t.chamber === 'senate' ? 'sen' : 'rep', start: t.start, end: t.end, state: t.state, district: t.district ?? undefined, party: t.party })) })
    const list = published([
      person('J000001', [['house', '2026-12-20', '2027-01-03']]), person('S000001', [['house', '2025-02-04', '2027-01-03']]),
      person('R000001', [['house', '2025-01-03', '2027-01-03']]), person('H000001', [['house', '2025-01-03', '2026-12-18'], ['senate', '2026-12-18', '2029-01-03']]),
    ].map(entry), [person('L000001', [['house', '2025-01-03', '2026-12-24']], false)].map(entry))

    // A dry run says the same and writes nothing.
    const dry = await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: list, dryRun: true })
    expect(writes(d)).toEqual([])
    const plan = await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: list })
    expect(changesIn(plan!)).toBe(changesIn(dry!))

    expect(await termsOf('J000001')).toEqual([[119, 'house', '2026-12-20', null]])
    expect(await termsOf('L000001')).toEqual([[119, 'house', '2025-01-03', '2026-12-24']])
    expect(await termsOf('S000001')).toEqual([[119, 'house', '2025-02-04', null]])
    expect(await termsOf('R000001')).toEqual([[119, 'house', '2025-01-03', null]])
    expect(await termsOf('H000001')).toEqual([[119, 'house', '2025-01-03', '2026-12-18'], [119, 'senate', '2026-12-18', null]])
    // Its dates stay, but nothing stands behind it any more.
    expect((await d.rows('member_congress_terms')).find((r) => r.bioguide_id === 'W000001')).toMatchObject({ term_start: '2025-01-03', term_end: null, source: 'withdrawn' })
    expect(withoutTime(await d.rows('politicians'))).toEqual(withoutTime(politicians.sort((a, b) => a.id.localeCompare(b.id))))
  })

  it('writes everything or nothing: a night that fails anywhere leaves no trace', async () => {
    await start(STORED)
    await fill()
    const list = published([...real.sitting, { id: { bioguide: 'Z000001' }, name: {}, terms: [{ type: 'rep', start: '2026-12-23', end: '2027-01-03', state: 'OH', district: 3, party: 'Democrat' }] }].map((p: any) => (
      p.id.bioguide === 'N000147' ? { ...p, terms: [...p.terms.slice(0, -1), { ...p.terms.at(-1), start: '2025-02-04' }] } : p)))
    const before = [await stored(), await d.rows('politicians'), await d.rows('etl_metadata')]
    // The last thing it writes is the new row.
    await postgres.exec(`CREATE FUNCTION stop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'the machine is gone'; END $$;
      CREATE TRIGGER stop BEFORE INSERT ON member_congress_terms FOR EACH ROW EXECUTE FUNCTION stop();`)
    await expect(syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: list })).rejects.toThrow('nothing written: the machine is gone')
    expect([await stored(), await d.rows('politicians'), await d.rows('etl_metadata')]).toEqual(before)
    await postgres.exec('DROP TRIGGER stop ON member_congress_terms; DROP FUNCTION stop();')

    expect(changesIn((await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: list }))!)).toBe(2)
    expect(await d.rows('politicians')).toEqual(before[1])
  })

  it('refuses a copy of the list older than the one written last', async () => {
    await start(STORED)
    await fill()
    const before = await stored()
    // Lindsey Graham still sits in it.
    const graham = real.former.find((p: any) => p.id.bioguide === 'G000359')
    const old = [[...real.sitting, { ...graham, terms: [...graham.terms.slice(0, -1), { ...graham.terms.at(-1), end: '2027-01-03' }] }], real.former.filter((p: any) => p !== graham)] as const
    await expect(syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: published(old[0], old[1], '2026-07-01') })).rejects.toThrow(/^nothing written: This list is from 2026-07-01.* older than the one of 2026-12-22/)
    expect(await stored()).toEqual(before)
    // A newer list that says so is a correction.
    expect(changesIn((await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: published(old[0], old[1], '2026-12-24') }))!)).toBe(1)
    expect((await termsOf('G000359')).at(-1)).toEqual([119, 'senate', '2025-01-03', null])
  })

  it('stops when another run was here since the rows were read', async () => {
    await start([row('A000001', 119), row('B000001', 119)], [])
    const plan = (end: string) => planTerms([person('A000001', [['house', '2025-01-03', end]], false), person('B000001', [['house', '2025-01-03', '2027-01-03']])], [row('A000001', 119), row('B000001', 119)], 118, CHRISTMAS)
    const [older, newer] = [plan('2026-12-20'), plan('2026-12-21')]
    const write = (p: any) => postgres.query('SELECT write_member_terms($1::jsonb)', [JSON.stringify(planForDatabase(p, PUBLISHED))])
    await write(newer)
    await expect(write(older)).rejects.toThrow('0 of 1 rows are still as they were read. Nothing was changed.')
    expect(await termsOf('A000001')).toEqual([[119, 'house', '2025-01-03', '2026-12-21']])
  })

  it('may be called by the nightly run only, and every other writer still has the trigger', async () => {
    await start([row('A000001', 119, { term_end: null })], [{ id: 'A000001', name: 'A', chamber: 'house', state: 'OH', district: null, party: 'Democrat', photo_url: null }])
    for (const [role, allowed] of [['anon', false], ['authenticated', false], ['service_role', true]] as const) {
      const outcome = await postgres.query('SELECT has_function_privilege($1, $2, $3) AS may', [role, 'write_member_terms(jsonb)', 'EXECUTE'])
      expect(outcome.rows).toEqual([{ may: allowed }])
    }
    await postgres.exec("UPDATE member_congress_terms SET district = '7'")
    expect((await d.rows('politicians'))[0]).toMatchObject({ party: 'D', district: '7' })
  })

  it('is taken back whole, also after nights in which entries went and came back', async () => {
    await start(STORED)
    const before = [withoutTime(await stored()), await d.rows('politicians'), await d.rows('etl_metadata')]
    await fill()
    // Kevin Hern's Senate term is missing one night and back the next, and somebody new comes.
    const hern = real.sitting.find((p: any) => p.id.bioguide === 'H001082')
    const others = real.sitting.filter((p: any) => p !== hern)
    await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: published([...others, { ...hern, terms: hern.terms.filter((t: any) => t.type === 'rep') }], real.former, '2026-12-23') })
    expect((await stored()).filter((r) => r.source === 'withdrawn')).toHaveLength(1)
    const newcomer = { id: { bioguide: 'Z000001' }, name: {}, terms: [{ type: 'rep', start: '2026-12-23', end: '2027-01-03', state: 'OH', district: 3, party: 'Democrat' }] }
    await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: published([...real.sitting, newcomer], real.former, '2026-12-24') })

    await postgres.exec(UNDO_SQL)
    expect([withoutTime(await stored()), await d.rows('politicians'), await d.rows('etl_metadata')]).toEqual(before)
    // The nightly run leaves it alone again, and a second undo says so.
    expect(await syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: published() })).toBeNull()
    await expect(postgres.exec(UNDO_SQL)).rejects.toThrow('The first fill has not run. Nothing was changed.')
  })

  it('goes through a new Congress without calling anybody the wrong thing', async () => {
    const [cantwell, norton, husted] = ['C000127', 'N000147', 'H001104']
    await start(STORED)
    await fill()
    const before = await d.rows('politicians')
    const night = (time: string, list = published(real.sitting, real.former, time)) => syncMemberTerms(d.db, { now: new Date(time), fetchList: list })
    const last = async (id: string, n = 1) => (await termsOf(id)).slice(-n)

    // The night before: the old Congress still sits.
    await night('2027-01-03T11:00:00Z')
    expect(await last(cantwell)).toEqual([[119, 'senate', '2025-01-03', null]])

    // After noon with a list that does not know the new terms. A senator with
    // four years left goes on. A delegate whose term ran out keeps an open row
    // in the old Congress: nobody has said whether she stays.
    await night('2027-01-03T17:05:00Z')
    expect(await last(cantwell, 2)).toEqual([[119, 'senate', '2025-01-03', '2027-01-03'], [120, 'senate', '2027-01-03', null]])
    expect(await last(norton)).toEqual([[119, 'house', '2025-01-03', null]])
    expect(await last(husted)).toEqual([[119, 'senate', '2025-01-21', '2026-12-15']])

    // The list moves her to those who left, and shows a member's new term.
    const entry = (id: string) => real.sitting.find((p: any) => p.id.bioguide === id)
    const titus = entry('T000468')
    const next = published(
      [...real.sitting.filter((p: any) => ![norton, 'T000468'].includes(p.id.bioguide)), { ...titus, terms: [...titus.terms, { ...titus.terms.at(-1), start: '2027-01-03', end: '2029-01-03' }] }],
      [...real.former, entry(norton)],
      '2027-01-04T03:22:00Z',
    )
    await night('2027-01-04T11:00:00Z', next)
    expect(await last(norton)).toEqual([[119, 'house', '2025-01-03', '2027-01-03']])
    expect(await last('T000468', 2)).toEqual([[119, 'house', '2025-01-03', '2027-01-03'], [120, 'house', '2027-01-03', null]])
    expect(withoutTime(await d.rows('politicians'))).toEqual(withoutTime(before))
  })
})

describe('the brakes', () => {
  const crowd = (n: number, terms: any[], sitting = true) => Array.from({ length: n }, (_, i) => person(`X${String(i).padStart(6, '0')}`, terms, sitting))
  const rowsFor = (people: ListMember[], congress = 119) => people.map((p) => row(p.id, congress))

  it('writes nothing when the list cannot be read, is too short or contradicts itself', async () => {
    vi.useFakeTimers()
    const d = await seeded(postgres, { terms: [row('A000001', 119)], politicians: [] })
    const reading = async (list: any) => {
      const outcome = syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: list }).then(() => 'wrote', (e) => e.message)
      await vi.advanceTimersByTimeAsync(10_000)
      return outcome
    }
    expect(await reading(async () => new Response('gone', { status: 503 }))).toContain('legislators-current.json: HTTP 503')
    expect(await reading(async () => { throw new Error('no network') })).toContain('no network')
    expect(await reading(async () => new Response('<html>', from(PUBLISHED)))).toMatch(/JSON|token/i)
    expect(await reading(async () => Response.json({ message: 'moved' }, from(PUBLISHED)))).toContain('holds no list of people')
    expect(await reading(async (url: string) => Response.json(Array(url.includes('current') ? 480 : 12_300).fill(nobody), from(PUBLISHED)))).toContain('holds 480 people, expected at least 500')
    expect(await reading(async (url: string) => Response.json(Array(url.includes('current') ? 537 : 9_000).fill(nobody), from(PUBLISHED)))).toContain('expected at least 12000')
    expect(await reading(async () => Response.json(Array(12_300).fill(nobody)))).toContain('does not say when it was published')
    expect(await reading(published(real.sitting, [...real.former, real.sitting[0]]))).toContain('both as sitting and as former')
    const broken = { ...real.sitting[0], terms: [{ type: 'sen', start: '2025-01-03', end: 'soon', state: 'WA' }] }
    expect(await reading(published([broken]))).toContain('a term it cannot mean for C000127')
    expect(writes(d)).toEqual([])
  })

  it('writes nothing when more members would leave than can be true', async () => {
    // Most in one month since 1973: 6. Most in one Congress: 24.
    const left = (n: number) => crowd(n, [['house', '2025-01-03', '2026-12-20']], false)
    const plan = (n: number) => planTerms(left(n), rowsFor(left(n)), 118, CHRISTMAS)
    expect(reasonToStop(plan(12), { nightly: true, now: CHRISTMAS })).toBeNull()
    expect(reasonToStop(plan(13), { nightly: true, now: CHRISTMAS })).toContain('would end the terms of 13 members in the middle of Congress 119')
    expect(reasonToStop(plan(40), { nightly: false, now: CHRISTMAS })).toBeNull()
    expect(reasonToStop(plan(41), { nightly: false, now: CHRISTMAS })).toContain('41 members')

    const d = await seeded(postgres, { terms: [...rowsFor(left(30)), row('A000001', 119)], politicians: [] })
    const former = left(30).map((p) => ({ id: { bioguide: p.id }, name: {}, terms: [{ type: 'rep', start: '2025-01-03', end: '2026-12-20', state: 'OH', district: 3, party: 'Democrat' }] }))
    await expect(syncMemberTerms(d.db, { now: CHRISTMAS, fetchList: published([], former) })).rejects.toThrow('nothing written: it would end the terms of 30 members')
    expect(writes(d)).toEqual([])
  })

  it('lets a new Congress through, but not half of it', () => {
    const now = new Date('2027-01-04T11:00:00Z')
    const gone = (n: number) => crowd(n, [['house', '2025-01-03', '2027-01-03']], false)
    const plan = (n: number) => planTerms(gone(n), rowsFor(gone(n)), 119, now)
    expect(reasonToStop(plan(138), { nightly: true, now })).toBeNull()
    expect(reasonToStop(plan(251), { nightly: true, now })).toContain('251 members leave with Congress 119')
    // Everybody going on is not leaving, however many they are.
    const stay = crowd(440, [['house', '2025-01-03', '2027-01-03'], ['house', '2027-01-03', '2029-01-03']])
    expect(reasonToStop(planTerms(stay, rowsFor(stay), 119, now), { nightly: true, now })).toBeNull()
  })

  it('goes on after a night that was cut off between those who come and those who go', () => {
    // 440 stay and have their new rows, 95 leave. Nobody was closed yet.
    const now = new Date('2027-01-05T11:00:00Z')
    const stay = crowd(440, [['house', '2025-01-03', '2027-01-03'], ['house', '2027-01-03', '2029-01-03']])
    const stored = [...rowsFor(stay), ...rowsFor(stay, 120)]
    const plan = planTerms(stay, stored, 119, now)
    expect(plan.dated).toHaveLength(440)
    expect(reasonToStop(plan, { nightly: true, now })).toBeNull()
  })

  it('stops when many who left would serve again, or many who sit are not on the list', () => {
    const back = (n: number) => { const people = crowd(n, [['house', '2025-01-03', '2027-01-03']]); return planTerms(people, people.map((p) => row(p.id, 119, { term_end: '2026-07-11' })), 118, CHRISTMAS) }
    expect(reasonToStop(back(2), { nightly: true, now: CHRISTMAS })).toBeNull()
    for (const nightly of [true, false]) expect(reasonToStop(back(3), { nightly, now: CHRISTMAS })).toContain('would have 3 members serve again after the day they left')
    const gone = (n: number) => planTerms([], rowsFor(crowd(n, [])), 118, CHRISTMAS)
    expect(reasonToStop(gone(5), { nightly: true, now: CHRISTMAS })).toBeNull()
    for (const nightly of [true, false]) expect(reasonToStop(gone(6), { nightly, now: CHRISTMAS })).toContain('does not know 6 members of Congress 119')
  })

  it('stops a night that would rewrite the table outside a new Congress', () => {
    const people = crowd(70, [['house', '2025-01-07', '2027-01-03']])
    // Fewer than 50 with the same start would be members who came late.
    const late = people.map((p, i) => ({ ...p, terms: [{ ...p.terms[0], start: `2025-0${1 + (i % 7) + 1}-07` }] }))
    const plan = planTerms(late, rowsFor(late), 118, CHRISTMAS)
    expect(plan.moved).toHaveLength(70)
    expect(reasonToStop(plan, { nightly: true, now: CHRISTMAS })).toContain('would change 70 rows in one night')
    expect(reasonToStop(plan, { nightly: false, now: CHRISTMAS })).toBeNull()
  })
})

describe('reading the list', () => {
  it('counts a term from January 3 when Congress first met a few days later', () => {
    // The list has the 111th begin on January 6, 2009.
    const everybody = Array.from({ length: 60 }, (_, i) => person(`X${String(i).padStart(6, '0')}`, [['house', '2009-01-06', '2011-01-03']], false))
    const late = person('L000001', [['house', '2009-07-16', '2011-01-03']], false)
    const plan = planTerms([...everybody, late], [...everybody, late].map((p) => row(p.id, 111, { source: 'congress_gov' })), 93, CHRISTMAS)
    expect(plan.moved.map((c) => [c.row.bioguide_id, c.set.term_start])).toEqual([['L000001', '2009-07-16']])
    expect(plan.dated).toHaveLength(60)
  })

  it('leaves a stray second row alone and keeps the right one', () => {
    // What a second run of the old backfill left behind for a senator sworn in on July 14.
    const stray = row('G000608', 119, { chamber: 'senate', district: null, source: 'congress_gov' })
    const right = row('G000608', 119, { chamber: 'senate', district: null, term_start: '2026-07-14', source: LIST })
    const plan = planTerms([person('G000608', [['senate', '2026-07-14', '2027-01-03']])], [stray, right], 118, CHRISTMAS)
    expect(plan.unknown).toEqual([stray])
    expect([plan.same, changesIn(plan)]).toEqual([1, 0])
  })

  it('drops its own corrections once the list has the right day', async () => {
    const murkowski = real.sitting.find((p: any) => p.id.bioguide === 'M001153')
    const first = async (start: string) => (await readList(published([{ ...murkowski, terms: [{ ...murkowski.terms[0], start }, ...murkowski.terms.slice(1)] }]))).people.find((p) => p.id === 'M001153')!.terms[0].start
    expect(await first('2003-01-07')).toBe('2002-12-20')
    expect(await first('2002-12-21')).toBe('2002-12-21')
  })

  it('does not end a term on the day itself while the member is listed as sitting', () => {
    const today = '2026-12-25'
    const terms = [['house', '2025-01-03', today]]
    const end = (sitting: boolean) => planTerms([person('A000001', terms, sitting)], [row('A000001', 119)], 118, CHRISTMAS).dated[0]?.set.term_end
    expect(end(true)).toBeUndefined()
    expect(end(false)).toBe(today)
  })

  it('waits for a term that has not begun', () => {
    const plan = planTerms([person('A000001', [['house', '2027-01-03', '2029-01-03']]), person('B000001', [['senate', '2026-12-28', '2029-01-03']])], [], 118, CHRISTMAS)
    expect(plan.added).toEqual([])
  })
})

describe('the look before the first fill', () => {
  it('prints every kind of change with its count and examples, and who is not on the list', async () => {
    const { people } = await readList(published())
    const plan = planTerms(people, STORED, 93, CHRISTMAS)
    const text = reportPlan(plan, people)
    expect(text).toContain('G000359 119 senate, Lindsey Graham: 2025-01-03 to now -> 2025-01-03 to 2026-07-11')
    expect(text).toContain('H001104 119 senate, Jon Husted: 2025-01-03 to now -> 2025-01-21 to 2026-12-15')
    expect(text).toContain('B000944 119 senate, Sherrod Brown: 2026-12-15 to now')
    expect(text).toMatch(/1 {2}rows the list does not know, left as they are \(0 for members who sit now\)\n {4}G000578 119 house, Matt Gaetz/)
    const counts = [...text.matchAll(/^ *(\d+) {2}/gm)].map((m) => Number(m[1]))
    expect(counts.reduce((a, b) => a + b, 0)).toBe(STORED.length + plan.added.length)
  })
})
