import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A briefing names somebody's current member of Congress. Congress.gov still
// calls Lauren Boebert current, days after she left.

const { getRoster } = vi.hoisted(() => ({ getRoster: vi.fn() }))
vi.mock('../../api/_lib/roster.js', () => ({ getRoster }))
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: {} }))

import { buildCivicBriefing } from '../../api/_lib/civicBriefing.js'

const listed = (bioguideId, name, state, district, chamber = 'House of Representatives') =>
  ({ bioguideId, name, state, district, partyName: 'Republican', terms: { item: [{ chamber }] } })
const LIST = [
  listed('B000825', 'Boebert, Lauren', 'Colorado', 4),
  listed('E000300', 'Evans, Gabe', 'Colorado', 8),
  listed('N000147', 'Norton, Eleanor Holmes', 'District of Columbia', 0),
  listed('S001198', 'Sullivan, Dan', 'Alaska', null, 'Senate'),
  listed('B001323', 'Begich, Nicholas J.', 'Alaska', 0),
]
const roster = (...members) => ({ byId: new Map(members.map(([id, serving, chamber, state, district]) => [id, { id, serving, chamber, state, district }])) })
const summary = async (target) => (await buildCivicBriefing({ target })).summary[0]

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    const path = new URL(url).pathname
    if (path === '/v3/member') return Response.json({ members: LIST })
    return Response.json({}, { status: 404 })
  }))
  getRoster.mockResolvedValue(roster(['B000825', false, 'house', 'CO', '4'], ['E000300', true, 'house', 'CO', '8'], ['N000147', true, 'house', 'DC', '0'], ['B001323', true, 'house', 'AK', '0']))
})
afterEach(() => vi.unstubAllGlobals())

describe('whom a briefing is about', () => {
  it('is nobody who left, by district or by name', async () => {
    await expect(summary('CO-4')).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND', status: 404 })
    await expect(summary('Lauren Boebert')).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND' })
    expect(await summary('CO-8')).toContain('Evans, Gabe is currently listed as a CO-8 representative')
  })

  it('is somebody new whom only Congress.gov has so far', async () => {
    expect(await summary('Dan Sullivan')).toContain('a AK senator')
  })

  it('names the seat right', async () => {
    expect(await summary('DC-0')).toContain('a DC Delegate in')
    expect(await summary('AK-0')).toContain('a AK-AL representative')
  })

  it('is nobody unconfirmed in the first hours of a Congress, and goes by the new district', async () => {
    getRoster.mockResolvedValue(roster(['B000825', null, 'house', 'CO', '4'], ['E000300', true, 'house', 'CO', '4']))
    await expect(summary('Lauren Boebert')).rejects.toMatchObject({ code: 'TARGET_NOT_FOUND' })
    expect(await summary('CO-4')).toContain('Evans, Gabe is currently listed as a CO-4 representative')
  })

  it('goes by Congress.gov alone when our roster cannot be read', async () => {
    getRoster.mockRejectedValue(new Error('down'))
    expect(await summary('CO-4')).toContain('Boebert, Lauren')
  })
})
