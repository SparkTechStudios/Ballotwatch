import { afterEach, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn(async () => ({ data: { bills: [{ title: 'Making appropriations for Example' }] } })))
vi.mock('axios', () => ({ default: { create: () => ({ get, interceptors: { request: { use: () => {} } } }) } }))
vi.mock('../../src/services/apiProxy', () => ({ CONGRESS_PROXY_BASE: '/x', LAST_UPDATED_FIRST: 'updateDate desc', installProxyPaths: () => {} }))

afterEach(() => { vi.useRealTimers(); vi.resetModules(); get.mockClear() })

it.each([
  ['2027-01-03T16:59:59.999Z', 119],
  ['2027-01-03T17:00:00.000Z', 120],
])('on %s looks for spending bills of the Congress that sits then', async (now, congress) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  const { fetchAppropriationsBills } = await import('../../src/services/shutdown')
  expect(await fetchAppropriationsBills()).toHaveLength(4)
  expect(get.mock.calls.map(([path]) => path)).toEqual(['hr', 's', 'hjres', 'sjres'].map((type) => `/bill/${congress}/${type}`))
})

it('does not keep the old Congress in memory past noon', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T16:59:00Z') })
  const { fetchAppropriationsBills } = await import('../../src/services/shutdown')
  await fetchAppropriationsBills()
  await fetchAppropriationsBills()
  expect(get).toHaveBeenCalledTimes(4)
  vi.setSystemTime(new Date('2027-01-03T17:01:00Z'))
  await fetchAppropriationsBills()
  expect(get).toHaveBeenLastCalledWith('/bill/120/sjres', expect.anything())
})
