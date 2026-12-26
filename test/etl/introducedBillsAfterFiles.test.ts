// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { extractIntroducedBills, listBills } from '../../etl/extractIntroducedBills'

// Until December 2026 this step asked Congress.gov for the details of up to a
// thousand bills a night, three requests each, in no particular order: 25 of the
// run's 45 minutes. It also read only the first 20 cosponsors of each.

const api = vi.hoisted(() => ({ calls: [] as [endpoint: string, params: any][], cosponsors: 2, list: [] as any[], broken: '', slow: 0 }))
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
const member = (_: unknown, i: number) => ({ bioguideId: `M${String(i).padStart(6, '0')}`, sponsorshipDate: '2026-12-24' })

vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../etl/utils.js')>()),
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  fetchCongressApi: async (endpoint: string, _key: string, params: any = {}) => {
    api.calls.push([endpoint, params])
    if (api.broken && endpoint.endsWith(api.broken)) throw new Error('Congress API error: 504')
    vi.setSystemTime(Date.now() + api.slow)
    if (endpoint === '/bill/119/hr') return { bills: api.list.slice(params.offset, params.offset + params.limit) }
    if (/^\/bill\/\d+\/[a-z]+$/.test(endpoint)) return { bills: [] }
    if (endpoint.endsWith('/committees')) {
      return { committees: [{ systemCode: 'hsag00', name: 'Agriculture Committee', chamber: 'House', activities: [{ name: 'Referred To', date: '2026-12-25T02:10:00Z' }] }] }
    }
    // As Congress.gov does: 20 unless asked for more, and never more than 250.
    if (endpoint.endsWith('/cosponsors')) return { cosponsors: Array.from({ length: api.cosponsors }, member).slice(params.offset ?? 0).slice(0, Math.min(params.limit ?? 20, 250)) }
    return { bill: DETAILS[endpoint] ?? { title: 'Any Act' } }
  },
}))

const config = { congressApiKey: 'k', supabaseUrl: 'u', supabaseServiceKey: 's', daysBack: 7, maxVotesPerRun: 100, dryRun: false } as never
const IN_FILES = new Set(['119-hr-1', '119-hr-2'])
const asked = () => api.calls.map(([endpoint]) => endpoint).filter((e) => !/^\/bill\/119\/[a-z]+$/.test(e))

beforeEach(() => { Object.assign(api, { cosponsors: 2, list: LIST, broken: '', slow: 0 }); api.calls.length = 0; vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-25T06:10:00Z') }) })
afterEach(() => { vi.useRealTimers() })

it('asks for the details of the bills the files lack, and for no others', async () => {
  const { bills, routings, cosponsors, stats } = await extractIntroducedBills(config, { congress: 119, inFiles: IN_FILES })

  // Number 4 has no committee and no cosponsor yet, so nobody asks for them.
  expect(asked()).toEqual(['/bill/119/hr/4', '/bill/119/hr/3', '/bill/119/hr/3/committees', '/bill/119/hr/3/cosponsors'])
  expect(stats).toMatchObject({ listed: 4, inFiles: 2, detailed: 2, emitted: 2, errors: [] })
  expect(bills.map((b) => [b.id, b.title, b.introduced_at, b.sponsor_bioguide_id, b.legislative_stage])).toEqual([
    ['119-hr-4', 'Bare Act', '2026-12-24', 'B000944', 'introduced'],
    ['119-hr-3', 'New Act', '2026-12-24', 'A000375', 'referred'],
  ])
  // Sent there on the evening of December 24 in Washington.
  expect(routings).toEqual([expect.objectContaining({ bill_id: '119-hr-3', committee_code: 'HSAG00', subcommittee_code: null, referred_at: '2026-12-24', activity_type: 'referred_to' })])
  expect(cosponsors.map((c) => [c.bill_id, c.bioguide_id])).toEqual([['119-hr-3', 'M000000'], ['119-hr-3', 'M000001']])
})

it('lists what changed in the last 100 days, newest first', async () => {
  await extractIntroducedBills(config, { congress: 119, inFiles: IN_FILES })
  const lists = api.calls.filter(([endpoint]) => /^\/bill\/119\/[a-z]+$/.test(endpoint))
  expect(lists.map(([endpoint]) => endpoint.split('/').at(-1))).toEqual(['hr', 's', 'hres', 'sres', 'hjres', 'sjres', 'hconres', 'sconres'])
  // With a plus sign instead of the space, Congress.gov sorts by nothing and says nothing.
  expect(lists[0][1]).toEqual({ sort: 'updateDate desc', limit: 250, offset: 0, fromDateTime: '2026-09-16T06:10:00Z', toDateTime: '2026-12-25T06:10:00Z' })
})

it('reads every cosponsor, not the first 20', async () => {
  api.cosponsors = 253
  const { cosponsors } = await extractIntroducedBills(config, { congress: 119, inFiles: IN_FILES })
  expect(new Set(cosponsors.map((c) => c.bioguide_id)).size).toBe(253)
  expect(api.calls.filter(([endpoint]) => endpoint.endsWith('/cosponsors')).map(([, params]) => params)).toEqual([{ limit: 250, offset: 0 }, { limit: 250, offset: 250 }])
})

// For the next night: a file with an older record of the bill must not take its place.
it('says how new each record is, also when only a part of it could be read', async () => {
  const read = () => extractIntroducedBills(config, { congress: 119, inFiles: IN_FILES })
  const dates = new Map([['119-hr-4', Date.parse('2026-12-25T04:00:00Z')], ['119-hr-3', Date.parse('2026-12-25T05:01:00Z')]])
  expect((await read()).dates).toEqual(dates)
  api.broken = '/cosponsors'
  const part = await read()
  expect([part.dates, part.routings.length, part.cosponsors.length]).toEqual([dates, 1, 0])
})

it('leaves out the committees and cosponsors of a bill when nobody can say how new they are', async () => {
  api.broken = '/hr/3'
  const { bills, routings, cosponsors, dates } = await extractIntroducedBills(config, { congress: 119, inFiles: IN_FILES })
  expect(asked().filter((endpoint) => /hr\/3\//.test(endpoint))).toEqual([])
  expect([bills.length, routings.length, cosponsors.length, [...dates.keys()]]).toEqual([2, 0, 0, ['119-hr-4']])
})

it('starts no request after the time limit, not even for the rest of a list', async () => {
  api.cosponsors = 600
  api.slow = 1000
  // The eight lists, number 4, then number 3 with its committees and the first 250 cosponsors.
  const { cosponsors, dates } = await extractIntroducedBills(config, { congress: 119, inFiles: IN_FILES, deadline: Date.now() + 11_500 })
  expect(api.calls.filter(([endpoint]) => endpoint.endsWith('/cosponsors')).map(([, params]) => params.offset)).toEqual([0])
  expect(cosponsors).toEqual([])
  expect([...dates.keys()]).toEqual(['119-hr-4', '119-hr-3'])
})

it.each([['a new Congress has none yet', new Set<string>()], ['they could not be read', undefined]])('asks for every bill when %s', async (_why, inFiles) => {
  const { stats } = await extractIntroducedBills(config, { congress: 119, inFiles })
  expect(stats).toMatchObject({ listed: 4, inFiles: 0, detailed: 4, emitted: 4 })
})

// Congress.gov answered 504 for whole days in December 2026.
it('asks for a bill every night until the files have it, also when nothing changes on it', async () => {
  const { bills: list } = await listBills(config, { congress: 119 })
  const night = async (day: string, inFiles = IN_FILES) => {
    vi.setSystemTime(new Date(`${day}T06:10:00Z`))
    return (await extractIntroducedBills(config, { congress: 119, list, inFiles })).cosponsors.length
  }
  api.broken = '/cosponsors'
  expect(await night('2027-01-04')).toBe(0)
  api.broken = ''
  expect(await night('2027-01-05')).toBe(2)
  api.calls.length = 0
  await night('2027-01-06', new Set([...IN_FILES, '119-hr-3', '119-hr-4']))
  expect(asked()).toEqual([])
})

it('takes the newest changes of all kinds of bills first, when there is no time for all', async () => {
  const bill = (type: string, number: number, updateDate: string) => [`119-${type.toLowerCase()}-${number}`, { ...LIST[0], type, number, updateDate }] as const
  const list = new Map([bill('HR', 7, '2026-12-20'), bill('HR', 8, '2026-12-02'), bill('S', 9, '2026-12-24'), bill('SRES', 10, '2026-12-19')]) as never
  const { stats } = await extractIntroducedBills(config, { congress: 119, list, inFiles: new Set(), maxDetailCalls: 3 })
  expect(asked()).toEqual(['/bill/119/s/9', '/bill/119/hr/7', '/bill/119/sres/10'])
  expect(stats).toMatchObject({ listed: 4, detailed: 3, emitted: 4 })
})

it('takes the list of the whole Congress as it was read, and leaves out what did not change in 100 days', async () => {
  const { bills: list } = await listBills(config, { congress: 119 })
  api.calls.length = 0
  const { stats } = await extractIntroducedBills(config, { congress: 119, list: new Map([...list, ['119-hr-5', { ...LIST[0], number: 5, updateDate: '2026-09-15' }]]), inFiles: IN_FILES })
  expect(asked()).toHaveLength(4)
  expect(api.calls).toHaveLength(4)
  expect(stats).toMatchObject({ listed: 5, inFiles: 2, detailed: 2, emitted: 2 })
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
