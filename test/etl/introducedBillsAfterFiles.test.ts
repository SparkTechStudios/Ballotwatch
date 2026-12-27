// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { readDates, rememberDates } from '../../etl/billFacts'
import { extractIntroducedBills, listBills, type ExtractIntroducedBillsOptions, type ListedBill } from '../../etl/extractIntroducedBills'

// Until December 2026 this step asked Congress.gov for the details of up to a
// thousand bills a night, three requests each, in no particular order: 25 of the
// run's 45 minutes. It also read only the first 20 cosponsors of each.

const api = vi.hoisted(() => ({ calls: [] as [endpoint: string, params: any][], cosponsors: 2, withdrew: 0, lost: 0, list: [] as any[], detail: {} as Record<string, unknown>, answer: undefined as unknown, broken: '', lacks: '', damage: null as null | [endpoint: string, change: (entry: any) => void], lostPage: -1, slow: 0 }))
const LIST = [
  { congress: 119, type: 'HR', number: '4', title: 'Bare Act', introducedDate: '2026-12-24', updateDate: '2026-12-25', latestAction: { text: 'Introduced in House' } },
  { congress: 119, type: 'HR', number: '3', title: 'New Act', introducedDate: '2026-12-24', updateDate: '2026-12-25', latestAction: { text: 'Referred to the House Committee on Agriculture.' } },
  { congress: 119, type: 'HR', number: '2', title: 'Changed Act', introducedDate: '2025-01-03', updateDate: '2026-12-25', latestAction: { text: 'Became Public Law No: 119-140.' } },
  { congress: 119, type: 'HR', number: '1', title: 'Known Act', introducedDate: '2025-01-03', updateDate: '2026-12-24', latestAction: { text: 'Referred to the House Committee on Agriculture.' } },
]
const DETAILS: Record<string, any> = {
  '/bill/119/hr/3': { title: 'New Act', introducedDate: '2026-12-24', updateDate: '2026-12-25T05:01:00Z', sponsors: [{ bioguideId: 'A000375', fullName: 'Rep. Arrington, Jodey C. [R-TX-19]', party: 'R', state: 'TX' }], committees: { count: 1 }, cosponsors: { count: 2 } },
  '/bill/119/hr/4': { title: 'Bare Act', introducedDate: '2026-12-24', updateDate: '2026-12-25T04:00:00Z', sponsors: [{ bioguideId: 'B000944', fullName: 'Rep. Brown', party: 'D', state: 'OH' }] },
}
const SPONSOR = DETAILS['/bill/119/hr/3'].sponsors
const member = (_: unknown, i: number) => ({ bioguideId: `M${String(i).padStart(6, '0')}`, sponsorshipDate: '2026-12-24', ...(i < api.withdrew ? { sponsorshipWithdrawnDate: '2026-12-25' } : {}) })
const referred = () => [{ name: 'Referred To', date: '2026-12-25T02:10:00Z' }]
/** The answer without one field of the first entry it has at "committees.subcommittees.systemCode". */
const without = (path: string, answer: any) => {
  const names = path.split('.'), field = names.pop()!
  delete names.reduce((entry, name) => [entry?.[name]].flat()[0], answer)?.[field]
  return answer
}

vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  fetchCongressApi: async (endpoint: string, _key: string, params: any = {}) => {
    api.calls.push([endpoint, params])
    if (api.broken && endpoint.endsWith(api.broken)) throw new Error('Congress API error: 504')
    vi.setSystemTime(Date.now() + api.slow)
    if (endpoint === '/bill/119/hr') return { bills: api.list.slice(params.offset, params.offset + params.limit) }
    if (/^\/bill\/\d+\/[a-z]+$/.test(endpoint)) return { bills: [] }
    // Number 4 has no committee and no cosponsor yet.
    if (/\/4\/c/.test(endpoint)) return { [endpoint.split('/').at(-1)!]: [], pagination: { count: 0 } }
    if (endpoint.endsWith('/committees')) {
      const answer = { committees: [{ systemCode: 'hsag00', name: 'Agriculture Committee', chamber: 'House', activities: referred(), subcommittees: [{ systemCode: 'hsag15', name: 'Forestry Subcommittee', activities: referred() }] }], pagination: { count: 1 } }
      if (api.damage?.[0] === endpoint) api.damage[1](answer.committees[0])
      return without(api.lacks, answer)
    }
    // As Congress.gov does: 20 unless asked for more, and never more than 250.
    if (endpoint.endsWith('/cosponsors')) {
      if (params.offset === api.lostPage) throw new Error('Congress API error: 503')
      const all = Array.from({ length: api.cosponsors }, member)
      return without(api.lacks, { cosponsors: all.slice(api.lost).slice(params.offset ?? 0).slice(0, Math.min(params.limit ?? 20, 250)), pagination: { count: all.length - api.withdrew, countIncludingWithdrawnCosponsors: all.length } })
    }
    if (api.answer) return api.answer
    const [, , congress, type, number] = endpoint.split('/')
    return without(api.lacks, { bill: { congress: Number(congress), type: type.toUpperCase(), number, title: 'Any Act', introducedDate: '2026-12-01', updateDate: '2026-12-24T08:00:00Z', ...structuredClone({ sponsors: SPONSOR, ...DETAILS[endpoint] }), ...api.detail } })
  },
}))

const config = { congressApiKey: 'k', supabaseUrl: 'u', supabaseServiceKey: 's', daysBack: 7, maxVotesPerRun: 100, dryRun: false } as never
// Numbers 1 and 2 are in the files, as they have been since their last change.
const FILES = { inFiles: new Set(['119-hr-1', '119-hr-2']), known: new Map([['119-hr-1', Date.parse('2026-12-24T09:00:00Z')], ['119-hr-2', Date.parse('2026-12-25T02:00:00Z')]]) }
/** The bills whose record was asked for. */
const asked = () => api.calls.map(([endpoint]) => endpoint).filter((e) => /^\/bill\/119\/[a-z]+\/\d+$/.test(e))

/** One night of etl/run.ts without files, with what the nights before remembered. */
const memory = { value: '{}' }
const db = { from: () => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: memory, error: null }) }) }),
  upsert: async ({ value }: { value: string }) => { memory.value = value; return { error: null } },
}) } as never
const night = async (day: string, list: Map<string, ListedBill>, options: ExtractIntroducedBillsOptions = {}) => {
  vi.setSystemTime(new Date(`${day}T06:10:00Z`))
  api.calls.length = 0
  const read = await extractIntroducedBills(config, { congress: 119, list, inFiles: new Set(), known: await readDates(db, 119), ...options })
  await rememberDates(db, 119, read.dates, { part: true })
  await rememberDates(db, 119, read.dates)
  return read
}
const listOf = (...bills: Array<[type: string, number: number, updateDate: string]>) =>
  new Map(bills.map(([type, number, updateDate]) => [`119-${type.toLowerCase()}-${number}`, { ...LIST[0], type, number, updateDate } as unknown as ListedBill]))

beforeEach(() => { memory.value = '{}'; Object.assign(api, { cosponsors: 2, withdrew: 0, lost: 0, list: LIST, detail: {}, answer: undefined, broken: '', lacks: '', damage: null, lostPage: -1, slow: 0 }); api.calls.length = 0; vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T06:10:00Z') }) })
afterEach(() => { vi.useRealTimers() })

it('asks for the details of the bills the files lack, and for no others', async () => {
  const { bills, routings, cosponsors, stats } = await extractIntroducedBills(config, { congress: 119, ...FILES })

  expect(api.calls.slice(8).map(([endpoint]) => endpoint)).toEqual(['4', '4/committees', '4/cosponsors', '3', '3/committees', '3/cosponsors'].map((part) => `/bill/119/hr/${part}`))
  expect(stats).toMatchObject({ listed: 4, unchanged: 2, detailed: 2, emitted: 2, errors: [] })
  expect(bills.map((b) => [b.id, b.title, b.introduced_at, b.sponsor_bioguide_id, b.legislative_stage])).toEqual([
    ['119-hr-4', 'Bare Act', '2026-12-24', 'B000944', 'introduced'],
    ['119-hr-3', 'New Act', '2026-12-24', 'A000375', 'referred'],
  ])
  // Sent there on the evening of December 24 in Washington.
  expect(routings).toEqual([null, 'HSAG15'].map((subcommittee_code) => expect.objectContaining({ bill_id: '119-hr-3', committee_code: 'HSAG00', subcommittee_code, referred_at: '2026-12-24', activity_type: 'referred_to' })))
  expect(cosponsors.map((c) => [c.bill_id, c.bioguide_id])).toEqual([['119-hr-3', 'M000000'], ['119-hr-3', 'M000001']])
})

it('lists what changed in the last 100 days, newest first', async () => {
  await extractIntroducedBills(config, { congress: 119, ...FILES })
  const lists = api.calls.filter(([endpoint]) => /^\/bill\/119\/[a-z]+$/.test(endpoint))
  expect(lists.map(([endpoint]) => endpoint.split('/').at(-1))).toEqual(['hr', 's', 'hres', 'sres', 'hjres', 'sjres', 'hconres', 'sconres'])
  // With a plus sign instead of the space, Congress.gov sorts by nothing and says nothing.
  expect(lists[0][1]).toEqual({ sort: 'updateDate desc', limit: 250, offset: 0, fromDateTime: '2026-09-16T06:10:00Z', toDateTime: '2026-12-25T06:10:00Z' })
})

it('reads every cosponsor, not the first 20', async () => {
  api.cosponsors = 253
  const { cosponsors } = await extractIntroducedBills(config, { congress: 119, ...FILES })
  expect(new Set(cosponsors.map((c) => c.bioguide_id)).size).toBe(253)
  expect(api.calls.filter(([endpoint]) => endpoint.endsWith('/3/cosponsors')).map(([, params]) => params)).toEqual([{ limit: 250, offset: 0 }, { limit: 250, offset: 250 }])
})

// On December 26, 2026 the record of 180 bills in the files was behind, half of them by two months or more.
it('asks for a bill that changed since the files saw it, however long ago that was', async () => {
  const list = new Map([...LIST.map((b) => [`119-hr-${b.number}`, b] as const), ['119-hr-5', { ...LIST[3], number: '5', updateDate: '2026-08-10' }]] as [string, ListedBill][])
  const behind = Date.parse('2026-07-01T09:00:00Z')
  const { stats } = await extractIntroducedBills(config, {
    congress: 119, list, inFiles: new Set([...list.keys()]), known: new Map([...list.keys()].map((id) => [id, id === '119-hr-5' ? behind : Date.parse('2026-12-25T03:00:00Z')])),
  })
  expect(asked()[0]).toBe('/bill/119/hr/5')
  expect(stats).toMatchObject({ listed: 5, unchanged: 4, detailed: 1, emitted: 1 })
})

// The files lack a cosponsor or a committee that is here: then Congress.gov decides (takeOut in billFacts.ts).
it('asks again for a bill that did not change, when it is told to, and says whether it was read whole', async () => {
  const read = Date.parse('2026-12-24T08:00:00Z')
  const night = () => extractIntroducedBills(config, { congress: 119, ...FILES, known: new Map([...FILES.known, ['119-hr-1', read]]), askAgain: new Set(['119-hr-1', '119-hr-9']) })
  const { dates, cosponsors, stats } = await night()
  expect(asked().sort()).toEqual(['/bill/119/hr/1', '/bill/119/hr/3', '/bill/119/hr/4'])
  expect(stats).toMatchObject({ unchanged: 1, detailed: 3 })
  expect(cosponsors.filter((c) => c.bill_id === '119-hr-1')).toHaveLength(2)
  expect(dates.get('119-hr-1')).toBe(read)
  api.broken = '/1/cosponsors'
  expect(Number.isInteger((await night()).dates.get('119-hr-1'))).toBe(false)
})

it('does not take an answer for whole that is older than the list: its server is behind', async () => {
  for (const [day, whole] of [['2026-12-24', true], ['2026-12-25', false]] as const) {
    expect(Number.isInteger((await night('2026-12-27', listOf(['HR', 1, day]))).dates.get('119-hr-1'))).toBe(whole)
    memory.value = '{}'
  }
})

// For the next night: a file with an older record of the bill must not take its place.
it('says how new each record is, and which ones were not read whole', async () => {
  const read = async (day = '2026-12-26') => {
    vi.setSystemTime(new Date(`${day}T06:10:00Z`))
    return extractIntroducedBills(config, { congress: 119, ...FILES })
  }
  const [four, three] = [Date.parse('2026-12-25T04:00:00Z'), Date.parse('2026-12-25T05:01:00Z')]
  expect((await read()).dates).toEqual(new Map([['119-hr-4', four], ['119-hr-3', three]]))
  // On the day of the change it can change again.
  expect((await read('2026-12-25')).dates).toEqual(new Map([['119-hr-4', four - 0.5], ['119-hr-3', three - 0.5]]))
  api.broken = '/3/cosponsors'
  const part = await read()
  expect(part.dates).toEqual(new Map([['119-hr-4', four], ['119-hr-3', three - 0.5]]))
  expect([part.routings.length, part.cosponsors.length]).toEqual([2, 0])
})

it('reads the committees and cosponsors of a bill whose details fail, and dates them by the list', async () => {
  api.broken = '/hr/3'
  const { bills, routings, cosponsors, dates } = await extractIntroducedBills(config, { congress: 119, ...FILES })
  expect([bills.length, routings.length, cosponsors.length]).toEqual([2, 2, 2])
  expect(dates.get('119-hr-3')).toBe(Date.parse('2026-12-25T00:00:00Z') - 0.5)
})

const RECORD = { congress: 119, type: 'HR', number: '3', updateDate: '2026-12-25T05:01:00Z' }
it.each([
  ['is empty', { bill: {} }, 1],
  ['is about nothing', {}, 1],
  ['is about another bill', { bill: { ...RECORD, number: '33', title: 'Other Act', introducedDate: '2025-05-05', sponsors: [{ bioguideId: 'Z000001' }] } }, 1],
  ['has a date and nothing else', { bill: { updateDate: RECORD.updateDate } }, 1],
  ['lacks its sponsor', { bill: { ...RECORD, title: 'New Act', introducedDate: '2026-12-24' } }, 0],
])('never takes a bill for whole when the answer %s', async (_what, answer, errors) => {
  const list = listOf(['HR', 3, '2026-12-25'])
  api.answer = answer
  const first = await night('2026-12-26', list)
  expect([first.bills[0].title === 'Other Act', first.cosponsors.length, first.stats.errors.length]).toEqual([false, 2, errors])
  api.answer = undefined
  expect((await night('2026-12-27', list)).bills[0].sponsor_bioguide_id).toBe('A000375')
  await night('2026-12-28', list)
  expect(asked()).toEqual([])
})

// Everything we take from an answer. One of these can be missing for a night, and the next answer has it.
it.each([
  ...['title', 'introducedDate', 'updateDate', 'sponsors.bioguideId', 'sponsors.fullName', 'sponsors.party', 'sponsors.state'].map((field) => `bill.${field}`),
  ...['bioguideId', 'sponsorshipDate'].map((field) => `cosponsors.${field}`),
  ...['systemCode', 'name', 'activities', 'activities.name', 'activities.date'].flatMap((field) => [`committees.${field}`, `committees.subcommittees.${field}`]),
  'committees.chamber',
])('asks again for a bill whose answer lacked %s', async (field) => {
  const list = listOf(['HR', 3, '2026-12-25'])
  const all = await night('2026-12-26', list)
  memory.value = '{}'
  api.lacks = field
  const part = await night('2026-12-26', list)
  expect(Number.isInteger(part.dates.get('119-hr-3'))).toBe(false)
  // However many nights that takes, no committee that has its code is missing, and nothing we say for sure is wrong.
  expect((await night('2026-12-27', list)).routings).toEqual(part.routings)
  const codes: Record<string, unknown[]> = { 'committees.systemCode': [], 'committees.subcommittees.systemCode': [null] }
  expect(part.routings.map((row) => row.subcommittee_code)).toEqual(codes[field] ?? all.routings.map((row) => row.subcommittee_code))
  const says = ({ guess: _, ...row }: any) => Object.fromEntries(Object.entries(row).filter(([, value]) => value != null))
  for (const row of part.routings) expect(all.routings.find((right) => right.subcommittee_code === row.subcommittee_code)).toMatchObject(says(row))
  for (const row of part.cosponsors) expect(all.cosponsors.find((right) => right.bioguide_id === row.bioguide_id)).toMatchObject(says(row))
  api.lacks = ''
  const next = await night('2026-12-28', list)
  expect([next.bills, next.routings, next.cosponsors]).toEqual([all.bills, all.routings, all.cosponsors])
  await night('2026-12-29', list)
  expect(asked()).toEqual([])
})

// Nothing like this has been seen. But one such answer must not cost all the others their night.
it.each([
  ['an empty step', 'committees', (entry: any) => { entry.activities = [null] }, 2],
  ['steps in another form', 'committees', (entry: any) => { entry.activities = { item: 'Referred To' } }, 0],
  ['an empty subcommittee', 'committees', (entry: any) => { entry.subcommittees = [null] }, 0],
])('loads the other bills when an answer has %s', async (_what, name, damage, left) => {
  const list = listOf(['HR', 3, '2026-12-25'], ['HR', 5, '2026-12-24'])
  api.damage = ['/bill/119/hr/3/' + name, damage]
  const { bills, routings, cosponsors, dates } = await night('2026-12-26', list)
  expect([bills.length, cosponsors.length]).toEqual([2, 4])
  expect(routings.filter((row) => row.bill_id === '119-hr-5')).toHaveLength(2)
  expect(routings.filter((row) => row.bill_id === '119-hr-3')).toHaveLength(left)
  expect(['119-hr-3', '119-hr-5'].map((id) => Number.isInteger(dates.get(id)))).toEqual([false, true])
})

it('starts no request after the time limit, not even for the rest of a list', async () => {
  api.cosponsors = 600
  api.slow = 1000
  // The eight lists, number 4 with its two, then number 3 with its committees and the first 250 cosponsors.
  const { cosponsors, dates } = await extractIntroducedBills(config, { congress: 119, ...FILES, deadline: Date.now() + 13_500 })
  expect(api.calls.filter(([endpoint]) => endpoint.endsWith('/3/cosponsors')).map(([, params]) => params.offset)).toEqual([0])
  // What came is worth having. It is not all of it, and says nothing about who withdrew.
  expect([cosponsors.length, cosponsors.every((c) => c.withdrawn_at === undefined)]).toEqual([250, true])
  expect([...dates.keys()]).toEqual(['119-hr-4', '119-hr-3'])
  expect(Number.isInteger(dates.get('119-hr-3'))).toBe(false)
})

it('keeps the pages that came when a later one fails, and asks for the bill again', async () => {
  Object.assign(api, { cosponsors: 300, detail: { cosponsors: { count: 300 } }, lostPage: 250 })
  const list = listOf(['HR', 3, '2026-12-25'])
  for (const day of ['2026-12-26', '2026-12-27']) expect((await night(day, list)).cosponsors).toHaveLength(250)
  api.lostPage = -1
  expect((await night('2026-12-28', list)).cosponsors).toHaveLength(300)
  await night('2026-12-29', list)
  expect(asked()).toEqual([])
}, 30_000)

it.each([['a new Congress has none yet', new Set<string>()], ['they could not be read', undefined]])('asks for every bill when %s', async (_why, inFiles) => {
  const { stats } = await extractIntroducedBills(config, { congress: 119, inFiles })
  expect(stats).toMatchObject({ listed: 4, unchanged: 0, detailed: 4, emitted: 4 })
})

it('takes the newest changes of all kinds of bills first, when there is no time for all', async () => {
  const list = listOf(['HR', 7, '2026-12-20'], ['HR', 8, '2026-12-02'], ['S', 9, '2026-12-24'], ['SRES', 10, '2026-12-19'])
  const { stats } = await night('2026-12-25', list, { maxDetailCalls: 3 })
  expect(asked()).toEqual(['/bill/119/s/9', '/bill/119/hr/7', '/bill/119/sres/10'])
  expect(stats).toMatchObject({ listed: 4, detailed: 3, emitted: 4 })
  // The next night has time for the fourth: nothing changed on the others.
  await night('2026-12-26', list, { maxDetailCalls: 3 })
  expect(asked()).toEqual(['/bill/119/hr/8'])
})

// Congress.gov answered 504 for whole days in December 2026.
it('asks first for a bill of which a part could not be read, until it could', async () => {
  api.broken = '/3/cosponsors'
  expect((await night('2027-01-10', listOf(['HR', 3, '2026-12-25'], ['S', 1, '2027-01-09']))).cosponsors.map((c) => c.bill_id)).toEqual(['119-s-1', '119-s-1'])
  api.broken = ''
  // Number 1 changed later, and there is time for one.
  const later = listOf(['HR', 3, '2026-12-25'], ['S', 1, '2027-01-10'])
  expect((await night('2027-01-11', later, { maxDetailCalls: 1 })).cosponsors).toHaveLength(2)
  await night('2027-01-12', later, { maxDetailCalls: 1 })
  expect(asked()).toEqual(['/bill/119/s/1'])
})

it('asks again for a bill that changed after it was read, also on the same day', async () => {
  // Number 3 changed at 05:01 on December 25. The list has the day only.
  await night('2026-12-25', listOf(['HR', 3, '2026-12-25']))
  Object.assign(api, { cosponsors: 5, detail: { cosponsors: { count: 5 } } })
  expect((await night('2026-12-26', listOf(['HR', 3, '2026-12-25']))).cosponsors).toHaveLength(5)
  const { stats } = await night('2026-12-27', listOf(['HR', 3, '2026-12-25']))
  expect([stats.unchanged, asked()]).toEqual([1, []])
  await night('2026-12-28', listOf(['HR', 3, '2026-12-27']))
  expect(asked()[0]).toBe('/bill/119/hr/3')
})

it('takes the title and the stage of the list also for a bill it does not ask for', async () => {
  const signed = { ...LIST[2], title: 'An Act', latestAction: { text: 'Became Public Law No: 119-162.' } } as unknown as ListedBill
  const known = new Map([['119-hr-2', Date.parse('2026-12-25T02:00:00Z')]])
  const { bills } = await extractIntroducedBills(config, { congress: 119, list: new Map([['119-hr-2', signed]]), known })
  expect(asked()).toEqual([])
  // What it does not know is null, and the loader keeps what is stored.
  expect(bills).toEqual([expect.objectContaining({ id: '119-hr-2', title: 'An Act', legislative_stage: 'enacted', sponsor_bioguide_id: null, policy_area: null })])
})

// The list has the day of the bill's text when that came last, as for 642 of 21,053 bills in December 2026.
it('asks once for a bill of which only the text changed', async () => {
  api.detail = { updateDate: '2026-12-20T08:00:00Z', updateDateIncludingText: '2026-12-24T16:27:03Z' }
  const list = listOf(['HR', 3, '2026-12-24'])
  await night('2026-12-25', list)
  expect(asked()[0]).toBe('/bill/119/hr/3')
  await night('2026-12-26', list)
  expect(asked()).toEqual([])
})

it('uses nothing of an answer that is older than what is here, and asks again', async () => {
  const list = listOf(['HR', 3, '2026-12-25'])
  api.broken = '/cosponsors'
  await night('2026-12-26', list)
  Object.assign(api, { broken: '', detail: { updateDate: '2026-09-19T23:40:39Z', title: 'Old Act' } })
  const { bills, routings, cosponsors, dates } = await night('2026-12-27', list)
  expect([asked(), bills[0].title, routings, cosponsors, dates.size]).toEqual([['/bill/119/hr/3'], 'Bare Act', [], [], 0])
  api.detail = {}
  expect((await night('2026-12-28', list)).cosponsors).toHaveLength(2)
})

// Congress.gov counts 18 active cosponsors of H.R. 3321 and 19 with the one who withdrew, and lists 19.
const ONE_WITHDREW = { cosponsors: { count: 1, countIncludingWithdrawnCosponsors: 2 } }
it.each([
  ['a row is missing, says the list itself', { lost: 1, detail: { cosponsors: { count: 1 } } }, { lost: 0, detail: {} }, [null, null]],
  ['rows are missing, say the details', { detail: { cosponsors: { count: 5 } } }, { detail: {} }, [null, null]],
  ['the one who withdrew is missing', { cosponsors: 1, detail: ONE_WITHDREW }, { cosponsors: 2, withdrew: 1 }, ['2026-12-25', null]],
  ['it is the one from before the withdrawal', { detail: ONE_WITHDREW }, { withdrew: 1 }, ['2026-12-25', null]],
])('asks again when the cosponsors that came are not the ones Congress.gov counts: %s', async (_what, answer, later, withdrawn) => {
  const list = listOf(['HR', 3, '2026-12-25'])
  Object.assign(api, answer)
  await night('2026-12-26', list)
  Object.assign(api, later)
  expect((await night('2026-12-27', list)).cosponsors.map((c) => c.withdrawn_at)).toEqual(withdrawn)
  await night('2026-12-28', list)
  expect(asked()).toEqual([])
})

it('takes the list of the whole Congress as it was read, and writes nothing about what did not change in 100 days', async () => {
  const { bills: list } = await listBills(config, { congress: 119 })
  api.calls.length = 0
  const { stats } = await extractIntroducedBills(config, {
    congress: 119, inFiles: FILES.inFiles,
    list: new Map([...list, ['119-hr-5', { ...LIST[0], number: 5, updateDate: '2026-09-15' } as unknown as ListedBill]]),
    known: new Map([...FILES.known, ['119-hr-5', Date.parse('2026-09-15T08:00:00Z')]]),
  })
  expect(asked()).toHaveLength(2)
  expect(api.calls).toHaveLength(6)
  expect(stats).toMatchObject({ listed: 5, unchanged: 3, detailed: 2, emitted: 2 })
})

it('lists every bill of a Congress, page after page, and none of another one', async () => {
  // Congress.gov has answered a question about one Congress with a bill of another.
  api.list = [...Array.from({ length: 600 }, (_, i) => ({ congress: 119, type: 'HR', number: i + 1, title: `Act ${i + 1}` })), { congress: 118, type: 'HR', number: 7, title: 'Of the Congress before' }]
  const { bills, errors } = await listBills(config, { congress: 119 })
  expect(bills.size).toBe(600)
  expect(bills.get('119-hr-600')).toMatchObject({ title: 'Act 600' })
  expect([...bills.keys()].filter((id) => !id.startsWith('119-'))).toEqual([])
  expect(errors).toEqual([])
  expect(api.calls.slice(0, 4)).toEqual([[0, 'hr'], [250, 'hr'], [500, 'hr'], [0, 's']].map(([offset, type]) => [`/bill/119/${type}`, { sort: 'updateDate desc', limit: 250, offset }]))
})
