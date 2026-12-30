import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
  contributionsAmong, donorSample, hasNamesake, isSamePerson, yearLeft,
} from '../../src/services/donations.js'

describe('FEC campaign finance service', () => {
  beforeEach(() => {
    // Every race below is one of this cycle or of those before it.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 28) })
    axiosMock.get.mockReset()
    localStorage.clear()
  })
  afterEach(() => { vi.useRealTimers() })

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
              sub_id: '1',
            }, {
              // A tribe is no person, and stands on the line of the people.
              contributor_name: 'A BAND OF INDIANS',
              entity_type: 'ORG',
              contribution_receipt_amount: 1_000,
              sub_id: '3',
            }, {
              // A line that only explains another one.
              contributor_name: 'ACTBLUE',
              entity_type: 'PAC',
              contribution_receipt_amount: 499_144.73,
              memo_code: 'X',
              memoed_subtotal: true,
              sub_id: '2',
            }],
          },
        }
      }

      if (url === '/schedules/schedule_a/' && config.params?.line_number === 'F3-11C') {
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
      'A BAND OF INDIANS',
    ])
    expect(result.receiptsRead).toEqual({ people: 2, organizations: 1, committees: 1 })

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
          line_number: 'F3-11AI',
          two_year_transaction_period: 2026,
        }),
      }),
    )
  })

  // On the other lines are transfers between a campaign's own committees, refunds and interest. Pelosi's largest "donor" was one.
  it('asks only for contributions, also for a race for president', async () => {
    const asked = []
    axiosMock.get.mockImplementation(async (url, { params } = {}) => {
      if (url === '/schedules/schedule_a/') asked.push([params.line_number, params.is_individual, params.contributor_type])
      return { data: { results: url.endsWith('/committees/') ? [{ committee_id: 'C1', designation: 'P', cycles: [2026] }] : [] } }
    })
    await getCandidateDonors('S4VT00033', 2026)
    await getCandidateDonors('P40019242', 2026)
    expect(asked).toEqual([['F3-11AI', true, undefined], ['F3-11C', undefined, undefined], ['F3P-17A', true, undefined], ['F3P-17C', undefined, undefined]])
  })

  it('counts a receipt once, and none that only explains another or took money back', () => {
    const receipt = (sub_id, contribution_receipt_amount, change) => ({ sub_id, contribution_receipt_amount, ...change })
    const [one, two, other, another] = [receipt('1', 5), receipt('2', 5), receipt(undefined, 5), receipt(undefined, 5)]
    expect(contributionsAmong([one, two, { ...one }, receipt('3', 5, { memo_code: 'X' }), receipt('4', 5, { memoed_subtotal: true }), receipt('5', -5), receipt('6', null), other, another])).toEqual([one, two, other, another])
  })

  it('does not turn a transient FEC failure into a zero-dollar total', async () => {
    axiosMock.get.mockRejectedValue(new Error('rate limited'))

    await expect(getCandidateDonors('H8NY15148', 2026)).resolves.toMatchObject({
      totalRaised: null,
      totalSpent: null,
      dataUnavailable: true,
    })
  })

  // Ruben Gallego: the FEC needed 15 seconds for the list of 200,000 receipts, and the page said "Unavailable" beside $65 million.
  it('keeps the totals when only the list of donors does not come, and asks for it again next time', async () => {
    let isSlow = true
    axiosMock.get.mockImplementation(async (url, { params } = {}) => {
      if (url === '/schedules/schedule_a/' && params.is_individual && isSlow) throw new Error('timeout')
      if (url === '/schedules/schedule_a/') return { data: { results: [{ sub_id: `${params.line_number}`, contributor_name: 'DOE, JANE', entity_type: 'IND', contribution_receipt_amount: 5 }] } }
      if (url.endsWith('/committees/')) return { data: { results: [{ committee_id: 'C00558627', name: 'GALLEGO FOR ARIZONA', designation: 'P', cycles: [2024] }] } }
      if (url.endsWith('/totals/')) return { data: { results: [{ receipts: 65_000_000, disbursements: 64_000_000, last_cash_on_hand_end_period: 7, coverage_end_date: '2024-12-31' }] } }
      return { data: { results: [{ candidate_id: 'S4AZ00139', name: 'GALLEGO, RUBEN', office: 'S', office_full: 'Senate', state: 'AZ', incumbent_challenge: 'I', election_years: [2024] }] } }
    })
    const read = () => getDonationsByPoliticianName('Ruben Gallego', 'AZ')
    expect(await read()).toMatchObject({ totalRaised: 65_000_000, totalSpent: 64_000_000, cashOnHand: 7, cycle: 2024, coverageEndDate: '2024-12-31', donors: [], dataUnavailable: true })
    isSlow = false
    const again = await read()
    expect(again.donors).toHaveLength(1)
    expect(again).toMatchObject({ totalRaised: 65_000_000, receiptsRead: { people: 1, committees: 1 } })
    expect(again).not.toHaveProperty('dataUnavailable')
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
    // He goes by his middle name. Only for a member whose state is known is that enough.
    answer([andrew, speaker])
    expect(await getDonationsByPoliticianName('Mike Johnson')).toBeNull()
    expect(await getDonationsByPoliticianName('Johnson')).toBeNull()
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
    // Nor when they ask for his father.
    expect(await found([{ ...kelly, name: 'KELLY, GEORGE J JR' }], 'Mike Kelly Sr.')).toBeNull()
    expect(await found([{ ...kelly, name: 'KELLY, GEORGE J JR' }], 'Mike Kelly jr')).toBe('H0PA03271')
    // Two people of the same name: the one who sits there.
    const [senator, challenger] = [['S4AK00214', 'SULLIVAN, DAN', 'I'], ['S6AK00001', 'SULLIVAN, DANIEL J', 'C']].map(([candidate_id, name, incumbent_challenge]) => ({ candidate_id, name, incumbent_challenge, office: 'S', state: 'AK', election_years: [2026] }))
    expect(await found([challenger, senator], 'Dan Sullivan', 'AK')).toBe('S4AK00214')
    // Also when only the other one is running this time.
    const lee = { candidate_id: 'S0UT00165', name: 'LEE, MIKE', office: 'S', state: 'UT', election_years: [2022], incumbent_challenge: 'I' }
    const david = { candidate_id: 'H6UT00001', name: 'LEE, DAVID MICHAEL', office: 'H', state: 'UT', election_years: [2026], incumbent_challenge: 'C' }
    expect(await found([david, lee], 'Mike Lee', 'UT')).toBe('S0UT00165')
  })

  /** The commission looks for each word as it is typed. */
  const answerWith = (candidates, state) => {
    const asked = []
    axiosMock.get.mockImplementation(async (url, { params } = {}) => {
      if (url !== '/candidates/search/') return { data: { results: [] } }
      asked.push(params.q)
      const words = params.q.toLowerCase().split(/[ ,]+/)
      return { data: { results: candidates.filter(([, filed]) => words.every((word) => filed.toLowerCase().split(/[ ,().]+/).some((each) => each.startsWith(word))))
        .map(([candidate_id, filed, incumbent_challenge, election_years]) => ({ candidate_id, name: filed, incumbent_challenge, election_years, office: candidate_id[0], state })) } }
    })
    return asked
  }

  // As the election commission had them on December 28, 2026. The page showed the money of a stranger, of a race from years ago, or none.
  it.each([
    ['Mike Kelly', 'PA', 'H0PA03271', [['H4PA03117', 'KELLY, MIKE', 'C', [2016, 2018]], ['H0PA03271', 'KELLY, GEORGE J JR', 'I', [2024, 2026]], ['H0PA11167', 'KELLY, BRIAN', 'C', [2010]]]],
    ['Rick Allen', 'GA', 'H2GA12121', [['H0GA02241', 'ALLEN, RICK', 'C', [2010, 2012]], ['H2GA12121', 'ALLEN, RICHARD W', 'I', [2024, 2026]]]],
    ['Andrew Ogles', 'TN', 'H2TN05446', [['H2TN04191', 'OGLES, WILLIAM ANDREW IV', 'C', [2002, 2006]], ['H2TN05446', 'OGLES, ANDY', 'I', [2022, 2024, 2026]]]],
    ['Donald Davis', 'NC', 'H2NC02287', [['H4NC01053', 'DAVIS, DONALD (DON)', 'O', [2004]], ['H0NC03040', 'DAVIS, DONALD SPENCER', 'C', [1990, 1992]], ['H2NC02287', 'DAVIS, DON', 'I', [2022, 2024, 2026]]]],
    ['Nick LaLota', 'NY', 'H2NY01190', [['H0NY02200', 'LALOTA, NICHOLAS JOSEPH', 'O', [2020]], ['H2NY01190', 'NICK, LALOTA', 'I', [2022, 2024, 2026]]]],
    ['Roger Wicker', 'MS', 'S8MS00196', [['H4MS01078', 'WICKER, ROGER F.', 'I', [2006, 2008]], ['S8MS00196', 'WICKER, ROGER SEN.', 'I', [2018, 2024, 2030]]]],
    ['John Boozman', 'AR', 'S0AR00150', [['H2AR03176', 'BOOZMAN, JOHN N', 'I', [2008, 2010]], ['S0AR00150', 'BOOZMAN, SEN. JOHN', 'I', [2016, 2022, 2028]]]],
    ['Peter Welch', 'VT', 'S2VT00235', [['H6VT00160', 'WELCH, PETER', 'I', [2020, 2022]], ['H8VT00034', 'WELCH, PETER', 'C', [1988]], ['S2VT00235', 'WELCH, PETER', 'I', [2022, 2028]]]],
    ['Adam Schiff', 'CA', 'S4CA00555', [['H0CA27085', 'SCHIFF, ADAM', 'I', [2022, 2024]], ['S4CA00555', 'SCHIFF, ADAM', 'I', [2024, 2030]]]],
    ['Ashley Hinson', 'IA', 'S6IA00314', [['H0IA01174', 'ARENHOLZ, ASHLEY HINSON', 'I', [2024, 2026]], ['S6IA00314', 'ARENHOLZ, ASHLEY HINSON', 'O', [2026]]]],
    ['Angie Craig', 'MN', 'S6MN00499', [['H6MN02131', 'CRAIG, ANGELA DAWN', 'I', [2024, 2026]], ['S6MN00499', 'CRAIG, ANGIE', 'O', [2026]]]],
    ['Raja Krishnamoorthi', 'IL', 'S6IL00482', [['H6IL08147', 'KRISHNAMOORTHI, S. RAJA', 'I', [2024, 2026]], ['S6IL00482', 'KRISHNAMOORTHI, S', 'O', [2026]]]],
    // New in their seat, so the commission has them as a candidate still, and somebody with that last name who sat or sits there.
    ['Darline Graham', 'SC', 'S6SC04437', [['S6SC04437', 'GRAHAM, DARLINE', 'C', [2026]], ['S0SC00149', 'GRAHAM, LINDSEY O.', 'I', [2020, 2026]]]],
    ['Julie Johnson', 'TX', 'H4TX32089', [['H4TX32089', 'JOHNSON, JULIE', 'O', [2024, 2026]], ['H2TX00015', 'JOHNSON, EDDIE BERNICE', 'I', [2020, 2022]]]],
    ['Alan Armstrong', 'OK', null, [['H6OK01000', 'ARMSTRONG, JOHN', 'C', [2006]]]],
    ['Dan Sullivan', 'AK', 'S4AK00214', [['S6AK00001', 'SULLIVAN, DANIEL J', 'C', [2026]], ['S4AK00214', 'SULLIVAN, DAN', 'I', [2020, 2026]]]],
    // Two members of one last name, and none under the name that people use.
    ['Sam Synthetic', 'TX', null, [['H1TX00001', 'SYNTHETIC, ADAM', 'I', [2026]], ['H1TX00002', 'SYNTHETIC, BEN', 'I', [2026]]]],
    // They have left, and the list of the comparison does not say so. Somebody else of that last name sits there.
    ['Matt Gaetz', 'FL', 'H6FL01119', [['H6FL01119', 'GAETZ, MATT', 'I', [2020, 2022, 2024]]]],
    ['Sam Synthetic', 'TX', 'H1TX00001', [['H1TX00001', 'SYNTHETIC, SAM', 'I', [2018, 2020]], ['H1TX00002', 'SYNTHETIC, BEN', 'I', [2024, 2026]]]],
    // Nor does somebody of nearly the same name who sat there until four years ago.
    ['Sam Synthetic', 'TX', 'H1TX00002', [['H1TX00001', 'SYNTHETIC, SAM A', 'I', [2020, 2022]], ['H1TX00002', 'SYNTHETIC, SAM B', 'O', [2026]]]],
    ['Sam Synthetic', 'TX', 'S1TX00002', [['S1TX00001', 'SYNTHETIC, SAM A', 'I', [2012, 2018]], ['S1TX00002', 'SYNTHETIC, SAM B', 'O', [2026]]]],
    // Two people of that name have left.
    ['Sam Synthetic', 'TX', null, [['H1TX00001', 'SYNTHETIC, SAM A', 'I', [2008, 2010]], ['S1TX00002', 'SYNTHETIC, SAM B', 'I', [2006, 2012]]]],
    // Two members whom only a middle name tells apart.
    ['Sam Synthetic', 'TX', null, [['H1TX00001', 'SYNTHETIC, SAM A', 'I', [2024, 2026]], ['S1TX00002', 'SYNTHETIC, SAM B', 'I', [2026]]]],
    // Somebody else with every word of the name does not sit there.
    ['Sam Synthetic', 'TX', 'H1TX00001', [['H1TX00001', 'SYNTHETIC, GEORGE J', 'I', [2024, 2026]], ['H1TX00002', 'JONES, SAM SYNTHETIC', 'C', [2026]]]],
    // An initial can be anybody's.
    ['Sam Synthetic', 'TX', 'H1TX00001', [['H1TX00001', 'SYNTHETIC, SAM JOE', 'I', [2024, 2026]], ['S1TX00002', 'SYNTHETIC, S', 'O', [2026]]]],
    // "HON." is no middle name.
    ['Sam Synthetic', 'TX', 'S1TX00002', [['H1TX00001', 'SYNTHETIC, SAM J.', 'I', [2024, 2026]], ['S1TX00002', 'SYNTHETIC, SAM HON.', 'O', [2026]]]],
    // Once a senator, and in the House since the last election.
    ['Sam Synthetic', 'TX', 'H1TX00001', [['S1TX00002', 'SYNTHETIC, SAM', 'I', [2022]], ['H1TX00001', 'SYNTHETIC, SAM', 'I', [2024, 2026]]]],
    // Somebody else has the name that people use, and whoever sits there is on file with the whole one.
    ['Daniel Synthetic', 'TX', 'H1TX00001', [['H1TX00002', 'SYNTHETIC, DANIEL J', 'C', [2026]], ['H1TX00001', 'SYNTHETIC, DAN', 'I', [2024, 2026]]]],
    // Nobody's "Jr." is a "Sr.", also when the seat is on file without either.
    ['Chris Synthetic Jr.', 'TX', 'H1TX00001', [['H1TX00001', 'SYNTHETIC, CHRIS', 'I', [2024, 2026]], ['S1TX00002', 'SYNTHETIC, CHRIS SR', 'C', [2026]]]],
  ].flatMap((each) => [[...each, '2026-12-28'], [...each, '2027-01-04']]))('takes the race that %s of %s has: %s', async (name, state, id, candidates, day) => {
    // In the first days of a Congress the commission's next cycle has begun, and nobody has reported anything in it.
    vi.setSystemTime(new Date(`${day}T12:00:00Z`))
    const asked = answerWith(candidates, state)
    expect((await getDonationsByPoliticianName(name, state))?.candidate.id ?? null).toBe(id)
    // One search. All readers share one allowance an hour there.
    expect(asked).toEqual([name.replace(' Jr.', '').split(' ').at(-1)])
  })

  // The FEC goes on calling them an incumbent, or a challenger if they lost, and a relative can sit there now.
  it.each([
    ['Rodney Davis', 'IL', 'H2IL13120', [['H2IL13120', 'DAVIS, RODNEY L', 'I', [2020, 2022]], ['H6IL07056', 'DAVIS, DANNY K', 'I', [2024, 2026]]]],
    ['John Delaney', 'MD', 'H2MD06195', [['H2MD06195', 'DELANEY, JOHN K', 'I', [2016, 2018]], ['H4MD06241', 'MCCLAIN DELANEY, APRIL', 'I', [2024, 2026]]]],
    ['John D. Dingell', 'MI', 'H6MI16034', [['H6MI16034', 'DINGELL, JOHN D. MR.', 'C', [2012, 2014]], ['H4MI12079', 'DINGELL, DEBBIE', 'I', [2024, 2026]]]],
    ['Rick Boucher', 'VA', 'H2VA09010', [['H2VA09010', 'BOUCHER, FREDERICK C', 'I', [2008, 2010]]]],
  ])('goes by the name for %s of %s, who has left Congress', async (name, state, id, candidates) => {
    const asked = answerWith(candidates, state)
    expect((await getDonationsByPoliticianName(name, state, { left: 2015 })).candidate.id).toBe(id)
    // What the browser keeps of a member is not used for somebody of that name who has left.
    asked.length = 0
    await getDonationsByPoliticianName(name, state)
    expect(asked).not.toHaveLength(0)
  })

  const inBoth = (years = [[2024, 2026], [2024, 2026]]) => [['H0IA01174', 'I', years[0]], ['S6IA00314', 'O', years[1]]]
    .map(([candidate_id, incumbent_challenge, election_years]) => ({ candidate_id, name: 'ARENHOLZ, ASHLEY HINSON', office: candidate_id[0], state: 'IA', incumbent_challenge, election_years }))
  /** `raised` by race and cycle: a sum, nothing for no report, or "fails". */
  const answerWithTotals = (candidates, raised) => {
    const asked = []
    axiosMock.get.mockImplementation(async (url, { params } = {}) => {
      if (url === '/candidates/search/') return { data: { results: candidates } }
      const of = url.match(/^\/candidate\/(\w+)\/totals\/$/)?.[1], total = raised[`${of} ${params.cycle}`]
      if (of) asked.push(`${of} ${params.cycle}`)
      if (of && total === 'fails') throw new Error('timeout')
      return { data: { results: of && total != null ? [{ receipts: total }] : [] } }
    })
    return asked
  }

  it.each([
    ['only one has something in it', null, 15_598_096, 'S6IA00314'], ['the Senate has more', 2_079_000, 7_563_000, 'S6IA00314'],
    ['the House has more', 2_152_000, 1_499_000, 'H0IA01174'], ['neither has anything yet', null, null, 'S6IA00314'],
    ['a report of nothing is more than no report', 0, null, 'H0IA01174'], ['both have reported nothing', 0, 0, 'S6IA00314'],
  ])('shows the race that has raised more when a member runs for both: %s', async (_, house, senate, id) => {
    const asked = answerWithTotals(inBoth(), { 'H0IA01174 2026': house, 'S6IA00314 2026': senate })
    const found = await getDonationsByPoliticianName('Ashley Hinson', 'IA')
    expect([found.candidate.id, found.totalRaised, found.cycle]).toEqual([id, id[0] === 'H' ? house : senate, 2026])
    // Each total once: the page needs the one that it shows, too.
    expect(new Set(asked).size).toBe(asked.length)
  })

  it('shows the race for the seat that a senator from the House has, also when the one for the House has raised more', async () => {
    answerWithTotals(inBoth([[2022, 2024], [2024]]).map((race) => ({ ...race, incumbent_challenge: 'I' })), { 'H0IA01174 2024': 9, 'S6IA00314 2024': 2 })
    const { candidate, totalRaised } = await getDonationsByPoliticianName('Ashley Hinson', 'IA')
    expect([candidate.id, totalRaised]).toEqual(['S6IA00314', 2])
  })

  it('shows the seat that somebody has had, who has left Congress long ago and then run for the Senate', async () => {
    const asked = answerWithTotals(inBoth([[2020, 2022], [2024]]).map((race) => ({ ...race, name: 'HINSON, ASHLEY' })), { 'H0IA01174 2022': 2, 'S6IA00314 2024': 9 })
    expect((await getDonationsByPoliticianName('Ashley Hinson', 'IA', { left: 2023 })).candidate.id).toBe('H0IA01174')
    expect(asked).toEqual(['H0IA01174 2022'])
    // On file for a race that has no report.
    localStorage.clear()
    answerWithTotals([{ candidate_id: 'S2OH00436', name: 'VANCE, J D', office: 'S', state: 'OH', incumbent_challenge: 'I', election_years: [2022, 2028] }], { 'S2OH00436 2022': 5 })
    vi.setSystemTime(new Date('2027-01-04T12:00:00Z'))
    expect(await getDonationsByPoliticianName('J. D. Vance', 'OH', { left: 2025 })).toMatchObject({ cycle: 2022, totalRaised: 5 })
  })

  // On January 3 whoever was not elected again leaves. Their page goes on showing the campaign that it showed the day before.
  it('looks up whoever has just left as on their last day', async () => {
    vi.setSystemTime(new Date('2027-01-04T12:00:00Z'))
    const shown = async (candidates, raised, left) => {
      localStorage.clear()
      answerWithTotals(candidates, raised)
      const { candidate, cycle } = await getDonationsByPoliticianName('Ashley Hinson', 'IA', { left })
      return [candidate.id, cycle]
    }
    expect(await shown(inBoth(), { 'S6IA00314 2026': 9 }, 2027)).toEqual(['S6IA00314', 2026])
    // The rule for members holds for whoever has left in this cycle, and for nobody who left before it.
    const both = inBoth([[2024, 2026], [2026]]).map((race) => ({ ...race, name: 'HINSON, ASHLEY' }))
    expect([await shown(both, { 'S6IA00314 2026': 9, 'H0IA01174 2026': 1 }, 2027), await shown(both, { 'S6IA00314 2026': 9, 'H0IA01174 2026': 1 }, 2026)]).toEqual([['S6IA00314', 2026], ['H0IA01174', 2026]])
    // Who did not run again was elected two years earlier. On that day the other one, with a race since, was no member.
    const [seat] = inBoth([[2022, 2024], []]), other = { ...seat, candidate_id: 'H1IA00001', name: 'HINSON, ASHLEY', incumbent_challenge: 'C', election_years: [2028] }
    expect(await shown([other, seat], { 'H0IA01174 2024': 9, 'H1IA00001 2028': 9 }, 2027)).toEqual(['H0IA01174', 2024])
  })

  it('names the district of the election that the money is from, also from what the browser has kept', async () => {
    const [seat] = inBoth(), johnson = { ...seat, candidate_id: 'H4TX32089', district: '33', election_years: [2024, 2026], election_districts: ['32', '33'] }
    const read = async (race, raised, clear = true) => { if (clear) localStorage.clear(); answerWithTotals([race], raised); const { candidate, cycle } = await getDonationsByPoliticianName('Ashley Hinson', 'IA'); return [candidate.district, cycle] }
    expect(await read(johnson, { 'H4TX32089 2024': 5 })).toEqual(['32', 2024])
    expect(await read(johnson, {}, false)).toEqual(['32', 2024])
    expect(await read(johnson, { 'H4TX32089 2024': 5, 'H4TX32089 2026': 6 })).toEqual(['33', 2026])
    // Without that list the FEC's one district is the newest one, and nobody knows the one before.
    const { election_districts: _, ...without } = johnson
    expect([await read(without, { 'H4TX32089 2024': 5 }), await read(without, { 'H4TX32089 2026': 6 })]).toEqual([[undefined, 2024], ['33', 2026]])
    // Elected in an odd year. When the next election is in the same cycle, the district is the newer one.
    expect(await read({ ...johnson, election_years: [2023, 2026] }, { 'H4TX32089 2024': 5 })).toEqual(['32', 2024])
    expect(await read({ ...johnson, election_years: [2025, 2026] }, { 'H4TX32089 2026': 6 })).toEqual(['33', 2026])
  })

  it('knows from their page at Congress.gov when somebody has left', () => {
    const terms = [{ congress: 118, startYear: 2023 }, { congress: 117, startYear: 2021, endYear: 2023 }]
    expect([{ currentMember: true, terms }, { terms }, undefined].map(yearLeft)).toEqual([undefined, undefined, undefined])
    expect([terms, { item: terms }, [{ congress: 118, endYear: 2024 }], undefined].map((each) => yearLeft({ currentMember: false, terms: each }))).toEqual([2025, 2025, 2024, 0])
  })

  it('does not use what the browser has kept by an older rule', async () => {
    const [house] = inBoth(), kept = JSON.stringify({ ts: Date.now(), data: { candidate: { id: 'H0IA00000' } } })
    answerWithTotals([house], {})
    for (const version of ['v5', 'v6']) localStorage.setItem(`fec_${version}_2026_ashley_hinson_ia`, kept)
    expect((await getDonationsByPoliticianName('Ashley Hinson', 'IA')).candidate.id).toBe('H0IA01174')
  })

  it('shows the newest campaign that has a report, also when a member has filed for the next one', async () => {
    vi.setSystemTime(new Date('2027-01-04T12:00:00Z'))
    const shown = async (candidates, raised) => {
      localStorage.clear()
      answerWithTotals(candidates, raised)
      const { candidate, cycle, totalRaised } = await getDonationsByPoliticianName('Ashley Hinson', 'IA')
      return [candidate.id, cycle, totalRaised]
    }
    const [house, senate] = inBoth([[2026, 2028], [2028]])
    expect(await shown([house], { 'H0IA01174 2026': 5 })).toEqual(['H0IA01174', 2026, 5])
    expect(await shown([house, senate], { 'H0IA01174 2026': 5 })).toEqual(['H0IA01174', 2026, 5])
    expect(await shown([house, senate], { 'H0IA01174 2026': 5, 'S6IA00314 2028': 1 })).toEqual(['S6IA00314', 2028, 1])
    // A senator who is up in 2028, and nobody goes back further than one election.
    const [, seat] = inBoth([[], [2016, 2022, 2028]])
    expect(await shown([{ ...seat, incumbent_challenge: 'I' }], { 'S6IA00314 2022': 7, 'S6IA00314 2016': 3 })).toEqual(['S6IA00314', 2022, 7])
    expect(await shown([{ ...seat, incumbent_challenge: 'I' }], { 'S6IA00314 2016': 3 })).toEqual(['S6IA00314', 2028, null])
  })

  // Kelly Morrison has filed for a special election to the Senate in 2027. The FEC has no cycle of 2027: that money is in the one of 2028.
  it('finds the money of a special election in an odd year under the cycle after it', async () => {
    vi.setSystemTime(new Date('2027-06-04T12:00:00Z'))
    const [house, senate] = inBoth([[2024, 2026], [2027]]), [elected] = inBoth([[2027], []])
    for (const [candidates, raised, expected] of [
      [[house, senate], { 'H0IA01174 2026': 5 }, ['H0IA01174', 2026, 5]],
      [[house, senate], { 'H0IA01174 2026': 5, 'S6IA00314 2028': 3 }, ['S6IA00314', 2028, 3]],
      [[elected], { 'H0IA01174 2028': 4 }, ['H0IA01174', 2028, 4]],
      [[elected], {}, ['H0IA01174', 2028, null]],
    ]) {
      localStorage.clear()
      answerWithTotals(candidates, raised)
      const { candidate, cycle, totalRaised } = await getDonationsByPoliticianName('Ashley Hinson', 'IA')
      expect([candidate.id, cycle, totalRaised]).toEqual(expected)
    }
  })

  // His father sat in the Senate until 2024, under the same name. Nothing of his stands on this page, whatever the answers are.
  it.each([['fails', null], [null, null], [7, 7]])('never shows a seat from before beside the one that somebody has now (its total: %s)', async (house, total) => {
    const [seat, other] = inBoth([[2022, 2024, 2026], [2012, 2018, 2024]])
    for (const day of ['2026-12-28', '2027-01-04']) for (const challenge of ['I', 'C']) {
      vi.setSystemTime(new Date(`${day}T12:00:00Z`))
      localStorage.clear()
      answerWithTotals([{ ...other, name: 'MENENDEZ, ROBERT', incumbent_challenge: challenge }, { ...seat, name: 'MENENDEZ, ROBERT J.' }], { 'H0IA01174 2026': house, 'H0IA01174 2024': house, 'S6IA00314 2024': 9 })
      const found = await getDonationsByPoliticianName('Robert Menendez', 'IA')
      expect([found.candidate.id, found.totalRaised]).toEqual(['H0IA01174', total])
    }
  })

  it('has nothing when the search fails, and asks again next time', async () => {
    let isDown = true
    const answer = answerWithTotals(inBoth().slice(0, 1), { 'H0IA01174 2026': 5 }), get = axiosMock.get.getMockImplementation()
    axiosMock.get.mockImplementation(async (...asked) => { if (isDown) throw new Error('timeout'); return get(...asked) })
    expect([await getDonationsByPoliticianName('Ashley Hinson', 'IA'), answer]).toEqual([null, []])
    isDown = false
    expect((await getDonationsByPoliticianName('Ashley Hinson', 'IA')).totalRaised).toBe(5)
  })

  it('keeps an answer for a day, and no longer', async () => {
    const asked = answerWithTotals(inBoth().slice(0, 1), { 'H0IA01174 2026': 5 })
    const read = async (time) => { vi.setSystemTime(new Date(time)); asked.length = 0; await getDonationsByPoliticianName('Ashley Hinson', 'IA'); return asked.length }
    expect([await read('2026-12-28T12:00:00Z'), await read('2026-12-29T11:59:00Z'), await read('2026-12-29T12:01:00Z')]).toEqual([1, 0, 1])
  })

  it('shows the race that it knows when the other one cannot be read, and asks again next time', async () => {
    const raised = { 'H0IA01174 2026': 2, 'S6IA00314 2026': 'fails' }
    answerWithTotals(inBoth(), raised)
    const read = async () => { const { candidate, totalRaised, isUnsure } = await getDonationsByPoliticianName('Ashley Hinson', 'IA'); return [candidate.id, totalRaised, ...(isUnsure ? ['unsure'] : [])] }
    expect(await read()).toEqual(['H0IA01174', 2, 'unsure'])
    raised['S6IA00314 2026'] = 9
    expect(await read()).toEqual(['S6IA00314', 9])
    // Now it is kept.
    raised['S6IA00314 2026'] = 1
    expect(await read()).toEqual(['S6IA00314', 9])
  })

  // Of a member "MS." is a title. Of anybody else it tells two people apart, and the last election counts, with or without a report.
  it('goes by the name as it is on file when there is no state', async () => {
    answerWith([['H2MI08204', 'MILLER, CANDICE MS.', 'C', [2022]], ['H6MI12181', 'MILLER, CANDICE S.', 'I', [2014, 2016]]], 'MI')
    const { candidate, cycle } = await getDonationsByPoliticianName('Candice Miller')
    expect([candidate.id, cycle]).toEqual(['H6MI12181', 2016])
  })

  it('says where the named donors come from', () => {
    expect(donorSample({ receiptsRead: { people: 100, committees: 87 } })).toBe('They are taken from the 100 largest contributions from people and the 87 largest contributions from other political committees to the main campaign committee. What its own other committees passed on to it is left out.')
    expect(donorSample({ receiptsRead: { people: 1, committees: 0 } })).toBe('They are taken from the one largest contribution from people to the main campaign committee. What its own other committees passed on to it is left out.')
    expect(donorSample({ receiptsRead: { people: 100, organizations: 2, committees: 12 } })).toMatch(/^They are taken from the 100 largest contributions from people and organizations and the 12 largest contributions from other political committees to/)
    expect(donorSample({})).toBe('')
  })

  it.each([
    ['Mike Johnson', 'JOHNSON, JAMES MICHAEL', false], ['Mike Lee', 'LEE, DAVID MICHAEL', false], ['Mike Johnson', 'JOHNSON, ANDREW', false], ['Chuck Schumer', 'SCHUMER, CHARLES E.', true],
    ['JD Vance', 'VANCE, J D', true], ['J. D. Vance', 'VANCE, J D', true], ['Randy K. Weber', 'WEBER, KEVIN K', false], ['J. Correa', 'CORREA, JOHN', false], ['Chris Van Hollen', 'VAN HOLLEN, CHRIS', true], ['Randy K. Weber Sr.', 'WEBER, RANDALL K. SR.', true],
    ['Marie Gluesenkamp Perez', 'PEREZ, MARIE GLUESENKAMP', true], ['Pelosi', 'PELOSI, NANCY', false], ['N. Pelosi', 'PELOSI, NANCY', false], ['Nancy Pelosi', 'PELOSI, PAUL', false], ['', 'PELOSI, NANCY', false],
  ])('%s and %s: %s', (called, name, same) => expect(isSamePerson(called, name)).toBe(same))

  it.each([
    ['John F. Kennedy', 'KENNEDY, JOHN PERKINS', false], ['John F. Kennedy', 'KENNEDY, JOHN', false], ['John F. Kennedy', 'KENNEDY, JOHN F', true], ['John F. Kennedy', 'KENNEDY, JOHN FITZGERALD', true],
    ['John Fitzgerald Kennedy', 'KENNEDY, JOHN F', true], ['David Michael Lee', 'LEE, MICHAEL', false], ['Michael Lee', 'LEE, DAVID MICHAEL', false], ['Lee, Michael', 'LEE, MICHAEL J', true], ['Chris Van Hollen', 'VAN HOLLEN, CHRISTOPHER J', true], ['Chris Van Hollen', 'HOLLEN, CHRIS', false],
    ['Robert F Kennedy Sr.', 'KENNEDY, ROBERT F JR', false], ['Kennedy, Robert F., Sr.', 'KENNEDY, ROBERT F JR', false], ['Robert F Kennedy Jr.', 'KENNEDY, ROBERT F JR', true], ['Robert F Kennedy', 'KENNEDY, ROBERT F JR', true], ['Robert F Kennedy III', 'KENNEDY, ROBERT F', true],
  ])('of anybody else every word has to fit: %s and %s: %s', (called, name, same) => expect(isSamePerson(called, name)).toBe(same))

  it('knows whether somebody else has run under just these words', async () => {
    const asked = []
    const answer = (...results) => axiosMock.get.mockImplementation(async (url, { params }) => { asked.push([url, params]); return { data: { results } } })
    const jamie = { name: 'JORDAN, JAMIE KAYE MS.', state: 'TX', incumbent_challenge: 'C' }, jim = { name: 'JORDAN, JAMES D.', state: 'OH', incumbent_challenge: 'I' }
    answer(jim, jamie, { name: 'JORDAN, BARBARA', state: 'TX', incumbent_challenge: 'C' })
    expect(await hasNamesake('Jamie Jordan', 'OH')).toBe(true)
    expect(asked).toEqual([['/candidates/search/', { q: 'jamie jordan', per_page: 100 }]])
    answer(jim, { name: 'JORDAN, BARBARA', state: 'TX', incumbent_challenge: 'C' })
    expect(await hasNamesake('Jamie Jordan', 'OH')).toBe(false)
    // The member under this very name is nobody else.
    answer({ name: 'SCOTT, BOBBY', state: 'VA', incumbent_challenge: 'I' })
    expect(await hasNamesake('Bobby Scott', 'VA')).toBe(false)
    answer({ name: 'SCOTT, BOBBY', state: 'VA', incumbent_challenge: 'C' })
    expect(await hasNamesake('Bobby Scott', 'VA')).toBe(true)
    axiosMock.get.mockRejectedValue(new Error('down'))
    await expect(hasNamesake('Jamie Jordan', 'OH')).rejects.toThrow('down')
  })

  // The page shows one person's money, so two people of one name are nobody.
  it('takes nobody when it can be two people', async () => {
    const john = (candidate_id, name, office, state, change) => ({ candidate_id, name, office, state, election_years: [2024], incumbent_challenge: 'C', ...change })
    const found = async (results, name, state) => {
      localStorage.clear()
      axiosMock.get.mockImplementation(async (url) => ({ data: { results: url === '/candidates/search/' ? results : [] } }))
      return (await getDonationsByPoliticianName(name, state))?.candidate.id ?? null
    }
    const tennessee = john('H4TN06192', 'KENNEDY, JOHN PERKINS', 'H', 'TN'), florida = john('H4FL00001', 'KENNEDY, JOHN', 'H', 'FL')
    expect(await found([tennessee], 'John F. Kennedy')).toBeNull()
    expect(await found([tennessee, florida], 'John Kennedy')).toBeNull()
    expect(await found([tennessee, { ...florida, state: 'TN', name: 'KENNEDY, JOHN QUINCY' }], 'John Kennedy')).toBeNull()
    // A father and his son.
    expect(await found([{ ...tennessee, name: 'KENNEDY, JOHN JR' }, { ...florida, state: 'TN', name: 'KENNEDY, JOHN SR' }], 'John Kennedy')).toBeNull()
    // One person in more than one race, also for president, which is in no state.
    expect(await found([tennessee, john('P1', 'KENNEDY, JOHN', 'P', 'US')], 'John Kennedy')).toBe('H4TN06192')
    // The member, who now runs for another office, and somebody of the same first and last name.
    const barry = john('H1', 'MOORE, BARRY', 'H', 'AL', { incumbent_challenge: 'I' }), senate = john('S1', 'MOORE, BARRY FELIX', 'S', 'AL', { election_years: [2026] })
    const other = john('H2', 'MOORE, BARRY T', 'H', 'AL', { election_years: [2026] })
    expect(await found([barry, senate, other], 'Barry Moore', 'AL')).toBe('S1')
    expect(await found([barry, other], 'Barry Moore', 'AL')).toBe('H1')
    // Somebody of the same first and last name who runs for the Senate, and two of them.
    expect(await found([{ ...barry, name: 'MOORE, BARRY FELIX' }, { ...senate, name: 'MOORE, BARRY T' }], 'Barry Moore', 'AL')).toBe('H1')
    expect(await found([barry, senate, { ...senate, candidate_id: 'S2', name: 'MOORE, BARRY T' }], 'Barry Moore', 'AL')).toBe('H1')
    expect(await found([barry, senate], 'Barry Moore', 'AL')).toBe('S1')
    // The race for the House was opened first, and has nothing in it any more.
    expect(await found([senate, { ...barry, election_years: [2024, 2026] }], 'Barry Moore', 'AL')).toBe('S1')
    expect(await found([{ ...barry, name: 'MOORE, BARRY F' }, senate], 'Barry Moore', 'AL')).toBe('S1')
  })

  it.each([['Mike Johnson', 'JOHNSON, JAMES MICHAEL', true], ['Mike Johnson', 'JOHNSON, ANDREW', false], ['Johnson', 'JOHNSON, JAMES MICHAEL', false]])('of a member, %s and %s: %s', (called, name, same) => expect(isSamePerson(called, name, true)).toBe(same))

  it('counts each topic of an industry on its own', async () => {
    const bills = ['Finance and Financial Sector', 'Economics and Public Finance', 'Health'].map((policy_area, i) => ({ id: `b${i}`, policy_area }))
    const votes = [['b0', 'Yea'], ['b0', 'Yes'], ['b1', 'Nay'], ['b1', 'No'], ['b1', 'Present'], ['b2', 'Yea']].map(([bill_id, position]) => ({ bill_id, position }))
    expect(await getMoneyVotesCorrelation([{ industry: 'Finance', totalAmount: 1, donorCount: 1 }], votes, bills)).toMatchObject([{ billsVotedOn: 4, yeaCount: 2, nayCount: 2, topics: { 'Finance and Financial Sector': { yes: 2, no: 0 }, 'Economics and Public Finance': { yes: 0, no: 2 } } }])
  })

  it('counts only a yes or a no about an industry', async () => {
    const bills = [{ id: 'b', policy_area: 'Science, Technology, Communications' }]
    const votes = (...positions) => positions.map((position) => ({ bill_id: 'b', position }))
    const google = [{ industry: 'Technology', totalAmount: 1, donorCount: 1 }]
    expect(await getMoneyVotesCorrelation(google, votes('Not Voting', 'Not Voting', 'Present'), bills)).toEqual([])
    expect(await getMoneyVotesCorrelation(google, votes('Yea', 'No', 'Not Voting'), bills)).toMatchObject([{ billsVotedOn: 2, yeaCount: 1, nayCount: 1 }])
  })
})
