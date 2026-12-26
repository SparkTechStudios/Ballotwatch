import { beforeEach, describe, expect, it, vi } from 'vitest'

const get = vi.hoisted(() => vi.fn())
vi.mock('axios', () => ({
  default: { create: () => ({ get, interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } } }) },
}))
vi.mock('../../src/lib/supabase', () => ({ supabase: { from: vi.fn() } }))

import { getBillActions, getBillCosponsors } from '../../src/services/congress'

const members = (from, count) => Array.from({ length: count }, (_, i) => ({ bioguideId: `X${String(from + i).padStart(6, '0')}` }))

beforeEach(() => { get.mockReset() })

describe('getBillCosponsors', () => {
  // H.R. 2102 has 342 cosponsors. Congress.gov gives 20 unless asked for more, and
  // the bill's page showed those 20 as all of them.
  it('reads every page', async () => {
    get.mockImplementation(async (_url, { params }) => ({ data: { cosponsors: members(params.offset, params.offset ? 92 : 250) } }))
    const { cosponsors, complete } = await getBillCosponsors('119', 'hr', '2102')
    expect(cosponsors).toHaveLength(342)
    expect(new Set(cosponsors.map((c) => c.bioguideId)).size).toBe(342)
    expect(complete).toBe(true)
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
    expect((await getBillCosponsors('119', 'hr', '1')).cosponsors.map((c) => c.bioguideId)).toEqual(['A000001', 'B000002'])
  })

  it('keeps what came when Congress.gov stops answering, and says that it is not all', async () => {
    get.mockResolvedValueOnce({ data: { cosponsors: members(0, 250) } }).mockRejectedValue(new Error('504'))
    const { cosponsors, complete } = await getBillCosponsors('119', 'hr', '2102')
    expect([cosponsors.length, complete]).toEqual([250, false])
    expect(await getBillCosponsors('119', 'hr', '1')).toEqual({ cosponsors: [], complete: false })
  })
})

// "Awaiting President" is only true when no later step is missing.
describe('getBillActions', () => {
  it('says whether these are all the steps', async () => {
    const actions = [{ text: 'Presented to President.' }, { text: 'Introduced in House' }]
    get.mockResolvedValueOnce({ data: { actions, pagination: { count: 2 } } })
    expect(await getBillActions('119', 'hr', '1')).toEqual({ actions, complete: true })
    expect(get).toHaveBeenCalledWith('/bill/119/hr/1/actions', { params: { limit: 250 } })
    get.mockResolvedValueOnce({ data: { actions, pagination: { count: 3 } } })
    expect(await getBillActions('119', 'hr', '1')).toEqual({ actions, complete: false })
    get.mockRejectedValueOnce(new Error('504'))
    expect(await getBillActions('119', 'hr', '1')).toEqual({ actions: [], complete: false })
  })
})
