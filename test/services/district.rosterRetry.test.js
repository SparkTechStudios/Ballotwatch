import { describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('axios', () => ({
  default: { create: () => ({ get, interceptors: { request: { use: vi.fn() } } }) },
}))

import { getHouseRepForDistrict, getSenatorsForState } from '../../src/services/district'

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

  it('asks for the members again once a new Congress is seated', async () => {
    const member = (bioguideId) => ({ data: { members: [{ bioguideId, state: 'Texas', district: 10, chamber: 'House', name: 'Member' }] } })
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-03T16:59:00Z') })
    get.mockReset().mockResolvedValueOnce(member('OLD')).mockResolvedValueOnce(member('NEW'))
    try {
      await expect(getHouseRepForDistrict('TX', '10')).resolves.toMatchObject({ bioguideId: 'OLD' })
      vi.setSystemTime(new Date('2027-01-03T17:00:00Z'))
      await expect(getHouseRepForDistrict('TX', '10')).resolves.toMatchObject({ bioguideId: 'NEW' })
    } finally { vi.useRealTimers() }
  })
})
