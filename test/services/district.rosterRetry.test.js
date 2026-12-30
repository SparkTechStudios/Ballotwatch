import { describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('axios', () => ({
  default: { create: () => ({ get, interceptors: { request: { use: vi.fn() } } }) },
}))
vi.mock('../../src/services/memberTerms', () => ({ getServices: async () => new Map() }))

import { getHouseRepForDistrict, getSenatorsForState } from '../../src/services/district'

// In the first days of a Congress the lookup may ask for the old one too. The date stands still before them.
vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T15:00:00Z') })

describe('Congress.gov roster cache', () => {
  it('shares the first request and lets a lookup recover after that request fails', async () => {
    get.mockRejectedValueOnce(new Error('temporary upstream failure'))
    get.mockResolvedValueOnce({ data: { members: [
      { bioguideId: 'H000001', state: 'New York', district: 10, chamber: 'House', name: 'House member' },
      { bioguideId: 'S000001', state: 'New York', chamber: 'Senate', name: 'Senator' },
    ] } })
    const failed = await Promise.allSettled([
      getHouseRepForDistrict('NY', '10'), getSenatorsForState('NY'),
    ])
    expect(failed.map(result => result.status)).toEqual(['rejected', 'rejected'])
    expect(get).toHaveBeenCalledTimes(1)
    await expect(getHouseRepForDistrict('NY', '10')).resolves.toMatchObject({ bioguideId: 'H000001' })
    expect(get).toHaveBeenCalledTimes(2)
  })
})
