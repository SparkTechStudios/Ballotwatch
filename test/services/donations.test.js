import { beforeEach, describe, expect, it, vi } from 'vitest'

const axiosMock = vi.hoisted(() => {
  const get = vi.fn()
  return {
    get,
    client: {
      get,
      interceptors: {
        request: { use: vi.fn() },
        response: { use: vi.fn() },
      },
    },
  }
})

vi.mock('axios', () => ({
  default: {
    create: vi.fn(() => axiosMock.client),
  },
}))

import {
  getCandidateDonors,
  getCurrentFecCycle,
  getDonationsByPoliticianName,
  getMoneyVotesCorrelation,
  donorSample, isSamePerson,
} from '../../src/services/donations.js'

describe('FEC campaign finance service', () => {
  beforeEach(() => {
    axiosMock.get.mockReset()
    localStorage.clear()
  })

  it('derives the active two-year FEC cycle instead of freezing the query to 2024', () => {
    expect(getCurrentFecCycle(new Date('2025-01-01T00:00:00Z'))).toBe(2026)
    expect(getCurrentFecCycle(new Date('2026-08-15T00:00:00Z'))).toBe(2026)
    expect(getCurrentFecCycle(new Date('2027-01-01T00:00:00Z'))).toBe(2028)
  })

  it('uses candidate totals for the selected cycle and requests de-duplicated current receipts', async () => {
    axiosMock.get.mockImplementation(async (url, config = {}) => {
      if (url === '/candidate/H8NY15148/committees/') {
        return {
          data: {
            results: [{
              committee_id: 'C00639591',
              name: 'ALEXANDRIA OCASIO-CORTEZ FOR CONGRESS',
              designation: 'P',
              cycles: [2024, 2026],
            }],
          },
        }
      }

      if (url === '/candidate/H8NY15148/totals/') {
        return {
          data: {
            results: [{
              cycle: 2026,
              receipts: 32_607_753.66,
              disbursements: 20_381_468.84,
              individual_contributions: 29_500_000,
              other_political_committee_contributions: 525_000,
              coverage_end_date: '2026-06-30',
            }],
          },
        }
      }

      if (url === '/schedules/schedule_a/' && config.params?.is_individual === true) {
        return {
          data: {
            results: [{
              contributor_name: 'CURRENT CYCLE DONOR',
              contributor_employer: 'ACME HEALTH',
              entity_type: 'IND',
              contribution_receipt_amount: 3_500,
            }],
          },
        }
      }

      if (url === '/schedules/schedule_a/' && config.params?.contributor_type === 'committee') {
        return {
          data: {
            results: [{
              contributor_name: 'CURRENT CYCLE PAC',
              entity_type: 'COM',
              contribution_receipt_amount: 5_000,
            }],
          },
        }
      }

      return { data: { results: [] } }
    })

    const result = await getCandidateDonors('H8NY15148', 2026)

    expect(result.totalRaised).toBe(32_607_753.66)
    expect(result.totalSpent).toBe(20_381_468.84)
    expect(result.individualTotal).toBe(29_500_000)
    expect(result.pacTotal).toBe(525_000)
    expect(result.cycle).toBe(2026)
    expect(result.coverageEndDate).toBe('2026-06-30')
    expect(result.donors.map((donor) => donor.name)).toEqual([
      'CURRENT CYCLE PAC',
      'CURRENT CYCLE DONOR',
    ])

    expect(axiosMock.get).toHaveBeenCalledWith(
      '/candidate/H8NY15148/totals/',
      { params: { cycle: 2026, per_page: 1 } },
    )
    expect(axiosMock.get).toHaveBeenCalledWith(
      '/schedules/schedule_a/',
      expect.objectContaining({
        params: expect.objectContaining({
          committee_id: 'C00639591',
          is_individual: true,
          two_year_transaction_period: 2026,
        }),
      }),
    )
  })

  it('does not turn a transient FEC failure into a zero-dollar total', async () => {
    axiosMock.get.mockRejectedValue(new Error('rate limited'))

    await expect(getCandidateDonors('H8NY15148', 2026)).resolves.toMatchObject({
      totalRaised: null,
      totalSpent: null,
      dataUnavailable: true,
    })
  })

  // Bernie Sanders: 4 entries, and the newest is an empty race for president.
  it('takes the race for Congress when the same name also has one for president', async () => {
    const entries = [
      { candidate_id: 'P40019242', name: 'SANDERS, BERNARD', office: 'P', state: 'US', election_years: [2024] },
      { candidate_id: 'H8VT01016', name: 'SANDERS, BERNARD', office: 'H', state: 'VT', election_years: [2002, 2004] },
      { candidate_id: 'S4VT00033', name: 'SANDERS, BERNARD', office: 'S', state: 'VT', election_years: [2018, 2024] },
    ]
    const answer = (found) => axiosMock.get.mockImplementation(async (url) => ({
      data: { results: url === '/candidates/search/' ? found : [] },
    }))

    answer(entries)
    expect((await getDonationsByPoliticianName('Bernard Sanders')).candidate.id).toBe('S4VT00033')

    // Whoever only ran for president is still found.
    answer([entries[0]])
    localStorage.clear()
    expect((await getDonationsByPoliticianName('Bernard Sanders')).candidate.id).toBe('P40019242')
  })

  // The FEC knows nobody as "Mike Johnson", so it is asked for every Johnson.
  it('never takes somebody who only has the same last name', async () => {
    const andrew = { candidate_id: 'H6NY28061', name: 'JOHNSON, ANDREW', office: 'H', state: 'NY', election_years: [2026] }
    const speaker = { candidate_id: 'H6LA04138', name: 'JOHNSON, JAMES MICHAEL', office: 'H', state: 'LA', election_years: [2016, 2026] }
    const asked = []
    const answer = (found) => axiosMock.get.mockImplementation(async (url, { params } = {}) => {
      if (url !== '/candidates/search/') return { data: { results: [] } }
      asked.push(params)
      return { data: { results: params.q === 'Johnson' ? found : [] } }
    })
    answer([andrew])
    expect(await getDonationsByPoliticianName('Mike Johnson')).toBeNull()
    answer([andrew, speaker])
    expect((await getDonationsByPoliticianName('Mike Johnson')).candidate.id).toBe('H6LA04138')
    expect((await getDonationsByPoliticianName('Mike Johnson', 'LA')).candidate.id).toBe('H6LA04138')
    expect(await getDonationsByPoliticianName('Mike Johnson', 'OH')).toBeNull()
    expect(asked.at(-1)).toEqual({ q: 'Johnson', per_page: 100, state: 'OH' })
  })

  // Of 558 members, 17 have a name on file that nobody calls them by (the FEC's list of candidates, December 27, 2026).
  it('knows a member under another first name only as the one who sits for that state', async () => {
    const kelly = { candidate_id: 'H0PA03271', name: 'KELLY, GEORGE J JR', office: 'H', state: 'PA', election_years: [2026], incumbent_challenge: 'I' }
    const other = { candidate_id: 'H6PA00001', name: 'KELLY, ROBERT', office: 'H', state: 'PA', election_years: [2026], incumbent_challenge: 'C' }
    const found = async (results, name = 'Mike Kelly', state = 'PA') => {
      localStorage.clear()
      axiosMock.get.mockImplementation(async (url) => ({ data: { results: url === '/candidates/search/' ? results : [] } }))
      return (await getDonationsByPoliticianName(name, state))?.candidate.id ?? null
    }
    expect(await found([other, kelly])).toBe('H0PA03271')
    expect(await found([other])).toBeNull()
    expect(await found([kelly, { ...other, incumbent_challenge: 'I' }])).toBeNull()
    expect(await found([kelly], 'Mike Kelly', '')).toBeNull()
    // Two people of the same name: the one who sits there.
    const [senator, challenger] = [['S4AK00214', 'SULLIVAN, DAN', 'I'], ['S6AK00001', 'SULLIVAN, DANIEL J', 'C']].map(([candidate_id, name, incumbent_challenge]) => ({ candidate_id, name, incumbent_challenge, office: 'S', state: 'AK', election_years: [2026] }))
    expect(await found([challenger, senator], 'Dan Sullivan', 'AK')).toBe('S4AK00214')
  })

  it('says where the named donors come from', () => {
    expect(donorSample({ receiptsRead: { people: 100, committees: 87 } })).toBe('They are taken from the 100 largest contributions from people and the 87 largest contributions from committees to the main campaign committee.')
    expect(donorSample({ receiptsRead: { people: 4, committees: 0 } })).toBe('They are taken from the 4 largest contributions from people to the main campaign committee.')
    expect(donorSample({})).toBe('')
  })

  it.each([
    ['Mike Johnson', 'JOHNSON, JAMES MICHAEL', true], ['Mike Johnson', 'JOHNSON, ANDREW', false], ['Chuck Schumer', 'SCHUMER, CHARLES E.', true],
    ['JD Vance', 'VANCE, J D', true], ['J. D. Vance', 'VANCE, J D', true], ['Randy K. Weber', 'WEBER, KEVIN K', false], ['J. Correa', 'CORREA, JOHN', false], ['Chris Van Hollen', 'VAN HOLLEN, CHRIS', true], ['Randy K. Weber Sr.', 'WEBER, RANDALL K. SR.', true],
    ['Marie Gluesenkamp Perez', 'PEREZ, MARIE GLUESENKAMP', true], ['Pelosi', 'PELOSI, NANCY', true], ['Nancy Pelosi', 'PELOSI, PAUL', false], ['', 'PELOSI, NANCY', false],
  ])('%s and %s: %s', (called, name, same) => expect(isSamePerson(called, name)).toBe(same))

  it('counts only a yes or a no about an industry', async () => {
    const bills = [{ id: 'b', policy_area: 'Science, Technology, Communications' }]
    const votes = (...positions) => positions.map((position) => ({ bill_id: 'b', position }))
    const google = [{ industry: 'Technology', totalAmount: 1, donorCount: 1 }]
    expect(await getMoneyVotesCorrelation(google, votes('Not Voting', 'Not Voting', 'Present'), bills)).toEqual([])
    expect(await getMoneyVotesCorrelation(google, votes('Yea', 'No', 'Not Voting'), bills)).toMatchObject([{ billsVotedOn: 2, yeaCount: 1, nayCount: 1 }])
  })
})
