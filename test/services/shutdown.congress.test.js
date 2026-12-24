import { afterEach, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn(async () => ({ data: { bills: [{ title: 'Making appropriations for Example' }] } })))
vi.mock('axios', () => ({ default: { create: () => ({ get, interceptors: { request: { use: () => {} } } }) } }))
vi.mock('../../src/services/apiProxy', () => ({ CONGRESS_PROXY_BASE: '/x', installProxyPaths: () => {} }))

afterEach(() => { vi.useRealTimers(); vi.resetModules(); get.mockClear() })

it.each([
  ['2026-12-24T12:00:00Z', 119],
  ['2027-01-04T12:00:00Z', 120],
])('on %s looks for spending bills of the Congress that sits then', async (now, congress) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
  const { fetchAppropriationsBills } = await import('../../src/services/shutdown')
  expect(await fetchAppropriationsBills()).toHaveLength(4)
  expect(get.mock.calls.map(([path]) => path)).toEqual(['hr', 's', 'hjres', 'sjres'].map((type) => `/bill/${congress}/${type}`))
})
