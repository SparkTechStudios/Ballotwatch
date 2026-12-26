// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchMembersForCongress, loadMemberCongressTerms } from '../../etl/sources/congressGovMembers'
import { seeded, startPostgres } from './termsDatabase'

// Regression: ISSUE-006 — the historical importer selected the first chamber
// in a member's full career, labeling Sanders's Senate years as House service
// and former House members' service as Senate service.
// Found by /qa on 2026-07-10.

function congressResponse(members: unknown[]): Response {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: vi.fn().mockResolvedValue({ members, pagination: {} }),
  } as unknown as Response
}

const sandersCareer = {
  item: [
    { chamber: 'House of Representatives', startYear: 1991, endYear: 2007 },
    { chamber: 'Senate', startYear: 2007 },
  ],
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Congress.gov historical chamber regression', () => {
  it('uses the Congress-scoped district instead of the first career term', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(congressResponse([{
        bioguideId: 'S000033',
        name: 'Sanders, Bernard',
        partyName: 'Independent',
        state: 'Vermont',
        district: 0,
        terms: sandersCareer,
      }]))
      .mockResolvedValueOnce(congressResponse([{
        bioguideId: 'S000033',
        name: 'Sanders, Bernard',
        partyName: 'Independent',
        state: 'Vermont',
        terms: sandersCareer,
      }]))
      .mockResolvedValueOnce(congressResponse([{
        bioguideId: 'P000218',
        name: 'Pepper, Claude',
        partyName: 'Democratic',
        state: 'Florida',
        district: 14,
        terms: {
          item: [
            { chamber: 'Senate', startYear: 1936, endYear: 1951 },
            { chamber: 'House of Representatives', startYear: 1963, endYear: 1989 },
          ],
        },
      }]))
    vi.stubGlobal('fetch', fetchMock)

    const sandersHouse = await fetchMembersForCongress(109, '2005-01-03', 'test-key')
    const sandersSenate = await fetchMembersForCongress(110, '2007-01-03', 'test-key')
    const pepperHouse = await fetchMembersForCongress(93, '1973-01-03', 'test-key')

    expect(sandersHouse.terms[0]).toMatchObject({ chamber: 'house', district: '0' })
    expect(sandersSenate.terms[0]).toMatchObject({ chamber: 'senate', district: null })
    expect(pepperHouse.terms[0]).toMatchObject({ chamber: 'house', district: '14' })
  })
})

// etl/memberTerms.ts keeps the dates of these rows. A second run of the
// backfill used to write over them: every start back to January 3, no ends.
describe('loading members of a Congress a second time', () => {
  it('adds only the members who have no row in that Congress', async () => {
    const left = { bioguide_id: 'H001104', congress: 119, chamber: 'senate', state: 'OH', district: null, party: 'R', term_start: '2025-01-21', term_end: '2026-12-15', source: 'congress_gov+congress_legislators' }
    const d = await seeded(await startPostgres(), { terms: [left], politicians: [] })
    const fresh = (bioguide_id: string) => ({ bioguide_id, congress: 119, term_start: '2025-01-03', chamber: 'senate' as const, state: 'OH', district: null, party: 'R', caucus: null, term_end: null, reason_for_end: null, source: 'congress_gov' })

    expect(await loadMemberCongressTerms(d.db, [fresh('H001104'), fresh('M001242')])).toBe(2)
    const rows = await d.rows('member_congress_terms')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject(left)
    expect(rows[1]).toMatchObject({ bioguide_id: 'M001242', term_start: '2025-01-03' })
  })
})
