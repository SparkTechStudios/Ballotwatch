import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('axios', () => ({
  default: { create: () => ({ get, interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}))
vi.mock('../../src/lib/supabase', () => ({ supabase: { from: vi.fn() } }))

import { getBillCosponsors } from '../../src/services/congress'

const members = (from, count) => Array.from({ length: count }, (_, i) => ({ bioguideId: `X${String(from + i).padStart(6, '0')}` }))

beforeEach(() => { get.mockReset() })

describe('getBillCosponsors', () => {
  // H.R. 2102 has 342 cosponsors. Congress.gov gives 20 unless asked for more, and
  // the bill's page showed those 20 as all of them.
  it('reads every page', async () => {
    get.mockImplementation(async (_url, { params }) => ({ data: { cosponsors: members(params.offset, params.offset ? 92 : 250) } }))
    const all = await getBillCosponsors('119', 'hr', '2102')
    expect(all).toHaveLength(342)
    expect(new Set(all.map((c) => c.bioguideId)).size).toBe(342)
    expect(get.mock.calls).toEqual([
      ['/bill/119/hr/2102/cosponsors', { params: { limit: 250, offset: 0 } }],
      ['/bill/119/hr/2102/cosponsors', { params: { limit: 250, offset: 250 } }],
    ])
  })

  it('leaves out who withdrew and keeps who signed on again', async () => {
    get.mockResolvedValue({ data: { cosponsors: [
      { bioguideId: 'A000001', sponsorshipDate: '2025-02-01' },
      { bioguideId: 'B000002', sponsorshipDate: '2025-02-01', sponsorshipWithdrawnDate: '2025-03-01' },
      { bioguideId: 'B000002', sponsorshipDate: '2025-04-01' },
      { bioguideId: 'C000003', sponsorshipDate: '2025-02-01', sponsorshipWithdrawnDate: '2025-05-01' },
    ] } })
    expect((await getBillCosponsors('119', 'hr', '1')).map((c) => c.bioguideId)).toEqual(['A000001', 'B000002'])
  })

  it('is empty when Congress.gov does not answer', async () => {
    get.mockRejectedValue(new Error('502'))
    expect(await getBillCosponsors('119', 'hr', '1')).toEqual([])
  })
})
