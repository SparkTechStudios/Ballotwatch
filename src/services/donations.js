import axios from 'axios'
import { FEC_PROXY_BASE, installProxyPaths } from './apiProxy'
import { haveOtherSuffix, nameWords, readName, readingName, sameGivenName } from '../../shared/memberNames.js'

// OpenFEC is public data, but programmatic requests require an API key. The
// same-origin proxy adds it server-side; the browser never holds it.
const FEC_BASE_URL = FEC_PROXY_BASE
const FEC_CACHE_VERSION = 'v7'

console.log('[Donations API] Initializing...')

// List of major corporations/companies to track
const MAJOR_COMPANIES = [
  'GOOGLE', 'ALPHABET', 'MICROSOFT', 'APPLE', 'AMAZON', 'META', 'FACEBOOK',
  'WALMART', 'EXXON', 'CHEVRON', 'BERKSHIRE', 'JOHNSON & JOHNSON', 'UNITEDHEALTH',
  'JPMORGAN', 'VISA', 'PROCTER & GAMBLE', 'MASTERCARD', 'BANK OF AMERICA', 'HOME DEPOT',
  'PFIZER', 'ABBVIE', 'COCA-COLA', 'PEPSICO', 'NIKE', 'DISNEY', 'NETFLIX',
  'BOEING', 'LOCKHEED', 'RAYTHEON', 'NORTHROP', 'GENERAL DYNAMICS',
  'GOLDMAN SACHS', 'MORGAN STANLEY', 'CITIGROUP', 'WELLS FARGO', 'BLACKROCK',
  'AT&T', 'VERIZON', 'COMCAST', 'T-MOBILE', 'CHARTER',
  'INTEL', 'NVIDIA', 'AMD', 'CISCO', 'ORACLE', 'IBM', 'SALESFORCE',
  'TESLA', 'FORD', 'GENERAL MOTORS', 'TOYOTA', 'HONDA',
  'MCDONALDS', 'STARBUCKS', 'CHIPOTLE',
  'CVS', 'WALGREENS', 'CIGNA', 'ANTHEM', 'HUMANA', 'AETNA',
  'SHELL', 'BP', 'CONOCOPHILLIPS', 'MARATHON', 'VALERO',
  'CATERPILLAR', '3M', 'HONEYWELL', 'UNION PACIFIC', 'UPS', 'FEDEX',
  'DELOITTE', 'KPMG', 'PWC', 'PRICEWATERHOUSE', 'ERNST & YOUNG', 'EY',
  'KOCH', 'BLACKSTONE', 'CARLYLE', 'KKR'
]

// Create FEC API client
const fecApi = axios.create({
  baseURL: FEC_BASE_URL,
})
installProxyPaths(fecApi)

/** FEC cycles cover two calendar years and are named for the even year. */
export const getCurrentFecCycle = (date = new Date()) => {
  const year = date.getUTCFullYear()
  return year % 2 === 0 ? year : year + 1
}

// Add request interceptor for logging
fecApi.interceptors.request.use(
  (config) => {
    console.log(`[FEC API] Request: ${config.method?.toUpperCase()} ${config.url}`)
    return config
  },
  (error) => {
    console.error('[FEC API] Request Error:', error)
    return Promise.reject(error)
  }
)

// Add response interceptor for logging
fecApi.interceptors.response.use(
  (response) => {
    console.log(`[FEC API] Response: ${response.status} from ${response.config.url}`)
    return response
  },
  (error) => {
    console.error('[FEC API] Response Error:', error.response?.status, error.response?.data || error.message)
    return Promise.reject(error)
  }
)

// Helper to normalize names for searching
const normalizeNameForSearch = (name) => {
  if (!name) return ''

  // Without titles and suffixes, also "Kennedy, Robert F., Sr."
  return readingName(name.replace(/^(Rep\.|Sen\.|Representative|Senator)\s*/i, ''))
    .replace(/\s+(Jr\.?|Sr\.?|III|II|IV)$/i, '')
    .trim()
}

// Extract last name for more reliable searching
const getLastName = (name) => {
  const normalized = normalizeNameForSearch(name)
  const parts = normalized.split(' ')
  return parts[parts.length - 1]
}

// The same word, or its initial.
const isSameWord = (one, other) => one === other || (Math.min(one.length, other.length) === 1 && one[0] === other[0])

/**
 * Whether the FEC's "JOHNSON, JAMES MICHAEL" is the person somebody calls "Mike Johnson". "JOHNSON, ANDREW" is not, and a last
 * name alone is nobody. Of a member the state is known, so one given name that fits is enough, also a middle one. Of anybody else
 * every word has to fit, the first one the first: "KENNEDY, JOHN PERKINS" is no John F. Kennedy, "LEE, DAVID MICHAEL" no Mike Lee.
 * And nobody's "Sr." is a "JR".
 */
export const isSamePerson = (called, fecName, isMember = false) => {
  const words = nameWords(normalizeNameForSearch(called))
  const [last, ...rest] = String(fecName || '').split(',')
  if (!words.length || !nameWords(last).includes(words.at(-1)) || haveOtherSuffix(called, fecName)) return false
  const given = nameWords(rest.join(' ')), before = words.slice(0, -1), names = before.filter((word) => word.length > 1)
  // One initial says nothing: "K" is Kevin and Karen.
  if (!names.length) return before.length > 1 && given.join('').startsWith(before.join(''))
  const isTogether = (word) => word.length === 2 && given.join('').startsWith(word)
  if (isMember) return names.some((word) => given.some((name) => sameGivenName(word, name)) || isTogether(word))
  return before.every((word, place) => (place === 0 ? sameGivenName(word, given[0]) || isTogether(word)
    : nameWords(last).includes(word) || given.slice(1).some((name) => isSameWord(name, word))))
}

const isIncumbent = (candidate) => candidate.incumbent_challenge === 'I'

const asFiled = (name) => nameWords(name).filter((word) => word !== 'mr' && word !== 'mrs')
// Of a member without any title: the FEC has "WICKER, ROGER F." and "WICKER, ROGER SEN.".
const asMember = (name) => readName(name).tokens

// "MOORE, BARRY", "MOORE, BARRY F" and "MOORE, BARRY FELIX" can be one person. "MOORE, BARRY T" is somebody else than the last two.
const canBeOne = (one, other, wordsOf) => {
  if (haveOtherSuffix(one.name, other.name)) return false
  const [short, long] = [one, other].map((candidate) => wordsOf(candidate.name)).sort((a, b) => a.length - b.length)
  return short.every((word) => long.some((each) => isSameWord(word, each)))
}

/**
 * The races of the one person whom these candidates are, or none. A member is the one who sits in Congress, also in the races from
 * before. A race for president is in no state. Two people of one name are nobody: the page would show the money of a stranger.
 */
const racesOfOne = (candidates, wordsOf = asFiled) => {
  const sitting = candidates.filter(isIncumbent)
  const races = sitting.length ? candidates.filter((candidate) => sitting.some((member) => canBeOne(member, candidate, wordsOf))) : candidates
  const states = new Set(races.filter(({ office }) => office !== 'P').map(({ state }) => state))
  if (states.size < 2 && races.every((one) => races.every((other) => canBeOne(one, other, wordsOf)))) return races
  return sitting.length && sitting.length < candidates.length ? racesOfOne(sitting, wordsOf) : []
}

/** Whether somebody else than the member who sits for this state has run under just these words. Fails when the FEC does not answer. */
export const hasNamesake = async (typed, state) => {
  const words = nameWords(normalizeNameForSearch(typed))
  const { data } = await fecApi.get('/candidates/search/', { params: { q: words.join(' '), per_page: 100 } })
  return data.results.some((candidate) => !(isIncumbent(candidate) && candidate.state === state) && words.every((word) => nameWords(candidate.name).includes(word)))
}

// Whoever sits in Congress was elected no longer ago than their term: two years for the House, six for the Senate. The FEC calls
// somebody who sat there long ago an incumbent too.
const racesUntil = ({ election_years: years }, cycle) => (years || []).filter((year) => Number.isInteger(year) && year <= cycle).sort((a, b) => b - a)
// A special election can be in an odd year, and the FEC files its money under the year after it.
const cycleOf = (year) => year + year % 2
const cyclesUntil = (candidate, cycle) => [...new Set(racesUntil(candidate, cycle).map(cycleOf))]
const isRecent = (candidate, cycle) => racesUntil(candidate, cycle)[0] >= cycle - (candidate.office === 'S' ? 6 : 2)

/**
 * The races of somebody who sits in Congress now, among everybody whom the FEC has found in their state, or none. First comes the
 * one who sits there, with a race for the Senate beside it, then whoever has run since the last election under that name. A name can
 * be that of somebody else: "KELLY, MIKE" of Pennsylvania ran in 2016, and the member is "KELLY, GEORGE J JR".
 */
const racesOfMember = (name, found, cycle) => {
  const words = nameWords(normalizeNameForSearch(name)), here = found.filter((candidate) => candidate.office !== 'P' && !haveOtherSuffix(name, candidate.name))
  const areOne = (one, other) => canBeOne(one, other, asMember)
  // "NICK, LALOTA" is Nick LaLota, and "ARENHOLZ, ASHLEY HINSON" Ashley Hinson. That is certain only of who sits there.
  const hasEveryWord = (candidate) => words.every((word) => nameWords(candidate.name).some((each) => sameGivenName(word, each)))
  const isTheirs = (candidate) => isSamePerson(name, candidate.name, true) || (isIncumbent(candidate) && hasEveryWord(candidate))
  const recent = here.filter((candidate) => isRecent(candidate, cycle)), theirs = recent.filter(isTheirs), seats = theirs.filter(isIncumbent)
  if (seats.length) {
    const isSince = (one, other) => racesUntil(one, cycle)[0] >= racesUntil(other, cycle)[0]
    // A member of the House who has also run for the Senate, now or since then. "KRISHNAMOORTHI, S" is "KRISHNAMOORTHI, S. RAJA", but
    // "JOHNSON, M" can be anybody.
    const given = ({ name: filed }) => asMember(filed.split(',').slice(1).join(' '))
    const isNext = (candidate, seat) => seat.office === 'H' && areOne(seat, candidate) && given(candidate).some((word) => given(seat).includes(word)) && isSince(candidate, seat)
    const next = recent.filter((candidate) => candidate.office === 'S' && !isIncumbent(candidate) && seats.every((seat) => isNext(candidate, seat)))
    if (next.length === 1) return [...next, ...seats]
    if (!seats.every((one) => seats.every((other) => areOne(one, other)))) return []
    // Somebody sits in one seat, the one that they were elected to last. Who has come from the House to the Senate sits there. And
    // Robert Menendez of the House is not his father, who sat in the Senate until 2024.
    const now = seats.filter((seat) => seats.every((other) => isSince(seat, other))), senate = now.filter((seat) => seat.office === 'S')
    return senate.length ? senate : now
  }
  if (theirs.length) return racesOfOne(theirs, asMember)
  // Nobody under that name sits there or has run lately, but somebody did sit there. They have left, and nobody has told us yet.
  const former = here.filter((candidate) => isIncumbent(candidate) && isSamePerson(name, candidate.name, true))
  if (former.length) return racesOfOne(former, asMember)
  // The FEC can know a member by a name that nobody uses. A state comes only with a name of our own record, so it is the one
  // member whom that state has under this last name. With two of them, or none, it is nobody.
  const sitting = recent.filter((candidate) => isIncumbent(candidate) && nameWords(candidate.name.split(',')[0]).includes(words.at(-1)))
  return new Set(sitting.map((candidate) => candidate.name)).size === 1 ? sitting : []
}

/** The year in which somebody has left Congress, by their page at Congress.gov, or nothing while they sit there. */
export const yearLeft = (member) => {
  if (member?.currentMember !== false) return undefined
  const terms = Array.isArray(member.terms) ? member.terms : member.terms?.item ?? []
  return Math.max(0, ...terms.map(({ endYear, congress }) => endYear || (congress ? 1789 + 2 * congress : 0)))
}

// The races on file at the FEC for a name — tries multiple name formats for reliable matching. With a state it is a member of
// Congress (`isMember`), or somebody who has left it long ago.
export const searchCandidateByName = async (name, state = '', { cycle = getCurrentFecCycle(), isMember = Boolean(state) } = {}) => {
  try {
    const searchName = normalizeNameForSearch(name)
    const lastName = getLastName(name)
    // Extract first name from normalized "FirstName LastName"
    const parts = searchName.split(' ')
    const firstName = parts.length > 1 ? parts[0] : ''

    console.log(`[Donations API] Searching FEC for candidate: "${searchName}" (first: ${firstName}, last: ${lastName})`)

    // Of a member the last name alone finds everybody whom the whole name does, and those who are on file with an initial or by
    // another first name. No state has a hundred candidates of one last name.
    const searchVariants = isMember ? [lastName] : [
      searchName,                               // "John Smith"
      `${lastName}, ${firstName}`,              // "Smith, John" (FEC format)
      `${lastName} ${firstName}`,               // "Smith John"
      lastName,                                  // "Smith" (just last name as fallback)
    ]
    const sitting = new Map()

    for (const variant of searchVariants) {
      console.log(`[Donations API] Trying search variant: "${variant}"`)
      const response = await fecApi.get('/candidates/search/', {
        params: {
          q: variant,
          // A last name alone can be that of hundreds of people.
          per_page: 100,
          ...(state && { state }),
        }
      })

      const variantCandidates = response.data.results || []
      console.log(`[Donations API] Variant "${variant}" found ${variantCandidates.length} candidates`)

      // Never somebody of another state, and never somebody who only has the same last name.
      const here = state ? variantCandidates.filter(c => c.state === state) : variantCandidates
      if (isMember) return racesOfMember(name, here, cycle)
      const same = here.filter(c => isSamePerson(name, c.name, Boolean(state)))
      if (same.length > 0) return racesOfOne(same)
      if (state) for (const c of here) if (isIncumbent(c) && !haveOtherSuffix(name, c.name) && nameWords(c.name.split(',')[0]).includes(nameWords(lastName).at(-1))) sitting.set(c.name, c)
    }

    // Who has left can be on file by another name too, as "BOUCHER, FREDERICK C".
    return sitting.size === 1 ? [...sitting.values()] : []
  } catch (error) {
    console.error('[Donations API] Error searching candidates:', error.response?.data || error.message)
    return []
  }
}

const primaryCommitteeForCycle = (committees, cycle) => [...committees].sort((a, b) => {
  const score = (committee) => {
    let value = 0
    if (committee.designation === 'P') value += 100
    if (committee.cycles?.includes(cycle)) value += 50
    if (committee.designation === 'A') value += 10
    return value
  }
  return score(b) - score(a)
})[0]

// The lines of a campaign's report on which contributions from people, tribes and other organizations and from other political
// committees stand. On the others are transfers from the campaign's own committees, loans, refunds and interest, which nobody gave.
const LINES = { congress: { people: 'F3-11AI', committees: 'F3-11C' }, president: { people: 'F3P-17A', committees: 'F3P-17C' } }

/** Each receipt once, and none of the entries that only explain another one ("memo"): the FEC leaves those out of its totals. */
export const contributionsAmong = (receipts) => {
  const seen = new Set()
  return receipts.filter((receipt) => {
    if (receipt.memo_code || receipt.memoed_subtotal || !(receipt.contribution_receipt_amount > 0)) return false
    if (receipt.sub_id && seen.has(receipt.sub_id)) return false
    seen.add(receipt.sub_id)
    return true
  })
}

const aggregateContributions = (contributions) => {
  const donorMap = {}
  const corporateDonors = []

  const isMajorCompany = (employer) => {
    if (!employer) return false
    const upperEmployer = employer.toUpperCase()
    return MAJOR_COMPANIES.some(company => upperEmployer.includes(company))
  }

  contributions.forEach(contrib => {
    const name = contrib.contributor_name || contrib.committee_name || 'Unknown'
    const employer = contrib.contributor_employer || ''
    const entityType = contrib.entity_type || 'IND'

    if (!donorMap[name]) {
      donorMap[name] = {
        name,
        occupation: contrib.contributor_occupation || '',
        employer,
        city: contrib.contributor_city || '',
        state: contrib.contributor_state || '',
        totalAmount: 0,
        contributionCount: 0,
        isCorporate: isMajorCompany(employer),
        entityType,
      }
    }
    donorMap[name].totalAmount += contrib.contribution_receipt_amount || 0
    donorMap[name].contributionCount += 1

    if (isMajorCompany(employer)) {
      const company = employer.toUpperCase()
      const existingCorp = corporateDonors.find(c => c.company === company)
      if (existingCorp) {
        existingCorp.totalAmount += contrib.contribution_receipt_amount || 0
        existingCorp.donorCount += 1
      } else {
        corporateDonors.push({
          company,
          totalAmount: contrib.contribution_receipt_amount || 0,
          donorCount: 1,
        })
      }
    }
  })

  return {
    donors: Object.values(donorMap)
      .sort((a, b) => b.totalAmount - a.totalAmount)
      .slice(0, 30),
    corporateDonors: corporateDonors.sort((a, b) => b.totalAmount - a.totalAmount),
  }
}

/** What a candidate has raised and spent in one cycle, or null without a report. Fails when the FEC does not answer. */
const totalsOf = async (candidateId, cycle) => {
  const { data } = await fecApi.get('/candidate/' + candidateId + '/totals/', { params: { cycle, per_page: 1 } })
  return data.results?.[0] || null
}

/** The newest campaign in this race that has a report. A cycle begins on January 1, and its first reports come in April. */
const newestCampaign = async (candidate, cycle) => {
  const years = cyclesUntil(candidate, cycle)
  for (const year of years.slice(0, 2)) {
    const totals = await totalsOf(candidate.candidate_id, year)
    if (totals) return { candidate, cycle: year, totals }
  }
  return { candidate, cycle: years[0] ?? cycle, totals: null }
}

// Get the totals of one cycle and the top itemized receipts for a candidate. `known`: the totals, when somebody has read them.
export const getCandidateDonors = async (candidateId, cycle = getCurrentFecCycle(), known = undefined) => {
  try {
    console.log(`[Donations API] Fetching cycle ${cycle} finance data for candidate ID: ${candidateId}`)

    const [committeeResponse, totals] = await Promise.all([
      fecApi.get('/candidate/' + candidateId + '/committees/', {
        params: { cycle, per_page: 100 },
      }),
      known === undefined ? totalsOf(candidateId, cycle) : known,
    ])

    const committees = committeeResponse.data.results || []
    console.log(`[Donations API] Found ${committees.length} committees`)

    const summary = {
      totalRaised: totals?.receipts ?? null,
      totalSpent: totals?.disbursements ?? null,
      cashOnHand: totals?.last_cash_on_hand_end_period ?? null,
      individualTotal: totals?.individual_contributions ?? null,
      pacTotal: totals?.other_political_committee_contributions ?? null,
      cycle,
      coverageEndDate: totals?.coverage_end_date || null,
      committees: committees.map(c => ({
        id: c.committee_id,
        name: c.name,
        designation: c.designation,
      })),
    }
    if (committees.length === 0) return { donors: [], ...summary }

    const mainCommittee = primaryCommitteeForCycle(committees, cycle)
    const committeeId = mainCommittee.committee_id

    const receiptParams = {
      committee_id: committeeId,
      per_page: 100,
      sort: '-contribution_receipt_amount',
      two_year_transaction_period: cycle,
    }
    const lines = /^P/i.test(candidateId) ? LINES.president : LINES.congress
    const receipts = await Promise.all([
      fecApi.get('/schedules/schedule_a/', {
        params: {
          ...receiptParams,
          // OpenFEC documents this filter as the non-earmarked individual
          // view to use when avoiding double-reported conduit transactions.
          is_individual: true,
          line_number: lines.people,
        },
      }),
      fecApi.get('/schedules/schedule_a/', {
        params: {
          ...receiptParams,
          line_number: lines.committees,
        },
      }),
    ]).catch((error) => console.error('[Donations API] Error fetching receipts:', error.message))
    // For a campaign with hundreds of thousands of receipts the FEC can need longer than the proxy waits. The totals are known.
    if (!receipts) return { donors: [], ...summary, dataUnavailable: true }

    const [individualResponse, committeeDonorResponse] = receipts
    const people = contributionsAmong(individualResponse.data.results || [])
    const fromCommittees = contributionsAmong(committeeDonorResponse.data.results || [])
    const contributions = contributionsAmong([...people, ...fromCommittees])
    console.log(`[Donations API] Found ${contributions.length} current-cycle itemized receipts`)

    const { donors, corporateDonors } = aggregateContributions(contributions)

    console.log(`[Donations API] Aggregated to ${donors.length} unique donors`)
    console.log(`[Donations API] Found ${corporateDonors.length} major corporate connections`)

    return {
      donors,
      // `donors` are the largest of these, by name.
      receiptsRead: { people: people.length, organizations: people.filter((receipt) => receipt.entity_type && receipt.entity_type !== 'IND').length, committees: fromCommittees.length },
      corporateDonors,
      corporateCount: corporateDonors.length,
      ...summary,
      orgTotal: 0,
    }
  } catch (error) {
    console.error('[Donations API] Error fetching donors:', error.message)
    return {
      donors: [],
      totalRaised: null,
      totalSpent: null,
      individualTotal: null,
      pacTotal: null,
      committees: [],
      cycle,
      dataUnavailable: true,
    }
  }
}

// localStorage cache with 24-hour TTL
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

function getCachedDonations(key) {
  try {
    const raw = localStorage.getItem(`fec_${key}`)
    if (!raw) return null
    const { data, ts } = JSON.parse(raw)
    if (Date.now() - ts > CACHE_TTL_MS) {
      localStorage.removeItem(`fec_${key}`)
      return null
    }
    return data
  } catch { return null }
}

function setCachedDonations(key, data) {
  try {
    localStorage.setItem(`fec_${key}`, JSON.stringify({ data, ts: Date.now() }))
  } catch { /* localStorage full or unavailable */ }
}

// The district of that election. The FEC names the newest one, and Julie Johnson ran in the 32nd in 2024 and in the 33rd in 2026.
const districtIn = ({ district, election_years: years = [], election_districts: districts = [] }, cycle) => (
  districts[years.map(cycleOf).lastIndexOf(cycle)] ?? (cycle >= Math.max(...years, 0) ? district : undefined)
)

// Get donations summary for a politician by their name. With a state it is a member of Congress, or somebody
// who has `left` it in that year.
export const getDonationsByPoliticianName = async (politicianName, state = '', { left = undefined } = {}) => {
  try {
    const activeCycle = getCurrentFecCycle()
    // Whoever has left in this cycle is looked up as on their last day, by the rule for members. Later they are a name on file.
    const isMember = Boolean(state) && !(left < activeCycle - 1)
    const lastDay = isMember && left ? 2 * Math.ceil((left - 1) / 2) : activeCycle
    // Check cache first
    const cacheKey = `${FEC_CACHE_VERSION}_${activeCycle}_${politicianName}_${state}${state && !isMember ? '_left' : ''}`.toLowerCase().replace(/\s+/g, '_')
    const cached = getCachedDonations(cacheKey)
    if (cached) {
      console.log(`[Donations API] Cache hit for: ${politicianName}`)
      return cached
    }

    console.log(`[Donations API] Getting donations for: ${politicianName}, state: ${state}`)

    // Search for the candidate, passing state for filtering
    const candidates = await searchCandidateByName(politicianName, state, { cycle: lastDay, isMember })

    if (candidates.length === 0) {
      console.log(`[Donations API] No FEC candidate found for: ${politicianName}`)
      return null
    }

    const [first, ...others] = [...candidates].sort((a, b) => {
      const score = (entry) => {
        const years = entry.election_years || []
        const latest = racesUntil(entry, activeCycle)[0] || 0
        // The FEC can also have a race for president under the same name, with
        // nothing in it. A race for Congress comes first.
        return (entry.office === 'P' ? -20_000 : 0)
          + (entry.state === state ? 10_000 : 0)
          + (years.includes(activeCycle) ? 5_000 : 0)
          + (state && entry.incumbent_challenge === 'I' ? 2_500 : 0)
          + latest
      }
      return score(b) - score(a)
    })
    let campaign = { candidate: first, cycle: cyclesUntil(first, activeCycle)[0] ?? activeCycle }
    let isUnsure = false
    if (state) {
      // The page shows the newest campaign that has a report. A member can run for the House and for the Senate, and of two in one
      // cycle it is the one that has raised more. When the FEC does not answer for one of them, it is the other one, and not for long.
      const races = [first, isMember && others.find(({ office }) => office !== first.office && office !== 'P')].filter(Boolean)
      const answers = await Promise.allSettled(races.map((race) => newestCampaign(race, activeCycle)))
      const campaigns = answers.flatMap(({ value }) => value ?? [])
      isUnsure = campaigns.length < races.length
      campaigns.sort((a, b) => Boolean(b.totals) - Boolean(a.totals) || b.cycle - a.cycle || (b.totals?.receipts ?? 0) - (a.totals?.receipts ?? 0) || (b.candidate.office === 'S') - (a.candidate.office === 'S'))
      if (campaigns.length) campaign = campaigns[0]
    }
    const { candidate, cycle: selectedCycle, totals } = campaign

    console.log(`[Donations API] Using candidate: ${candidate.name} (${candidate.candidate_id}) - ${candidate.state}`)

    // Get donors for this candidate
    const donorData = await getCandidateDonors(candidate.candidate_id, selectedCycle, totals)

    const result = {
      candidate: {
        id: candidate.candidate_id,
        name: candidate.name,
        party: candidate.party_full,
        office: candidate.office_full,
        state: candidate.state,
        district: districtIn(candidate, selectedCycle),
        electionYears: candidate.election_years
      },
      ...donorData,
      // The other race could not be read, and it can be the one to show.
      ...(isUnsure && { isUnsure }),
    }

    // Never turn a transient FEC failure into a 24-hour cached "$0" claim.
    if (!result.dataUnavailable && !isUnsure) setCachedDonations(cacheKey, result)

    return result
  } catch (error) {
    console.error('[Donations API] Error getting donations:', error.response?.data || error.message)
    return null
  }
}

/**
 * Get money-votes correlation for a politician.
 * Matches industry sectors of donors against policy_area of bills they voted on.
 * Only a yes or a no counts: a missed vote says nothing about a bill.
 * Returns: [{industry, donationAmount, billsVotedOn, yeaPercent, policyAreas, topics}]
 * `topics` has the yes and no votes of each policy area by itself: an industry can go by two of them.
 */
export const getMoneyVotesCorrelation = async (industryBreakdown, votes, bills) => {
  // Lazy import to avoid circular dependency
  const { INDUSTRY_TO_POLICY } = await import('../data/industryMap.js')

  if (!industryBreakdown || !votes || !bills) return []

  const correlations = []

  for (const sector of industryBreakdown) {
    if (['Retired', 'Self-Employed', 'Not Disclosed', 'Other'].includes(sector.industry)) continue

    const policyAreas = INDUSTRY_TO_POLICY[sector.industry]
    if (!policyAreas || policyAreas.length === 0) continue

    // Find bills matching this industry's policy areas
    const areaOf = new Map(bills
      .filter(b => b.policy_area && policyAreas.includes(b.policy_area))
      .map(b => [b.id || b.bill_id, b.policy_area]))

    if (areaOf.size === 0) continue

    // Find votes on those bills
    const matchingVotes = votes.filter(v => {
      if (!/^(yea|yes|nay|no)$/i.test(v.position || '')) return false
      const billId = v.bill_id || v.bills?.id
      return billId && areaOf.has(billId)
    })

    if (matchingVotes.length === 0) continue

    const topics = {}
    for (const v of matchingVotes) {
      const topic = topics[areaOf.get(v.bill_id || v.bills?.id)] ??= { yes: 0, no: 0 }
      topic[/^y/i.test(v.position) ? 'yes' : 'no'] += 1
    }
    const yeaVotes = Object.values(topics).reduce((sum, topic) => sum + topic.yes, 0)

    correlations.push({
      industry: sector.industry,
      donationAmount: sector.totalAmount,
      donorCount: sector.donorCount,
      billsVotedOn: matchingVotes.length,
      yeaCount: yeaVotes,
      nayCount: matchingVotes.length - yeaVotes,
      yeaPercent: Math.round((yeaVotes / matchingVotes.length) * 100),
      policyAreas,
      topics,
    })
  }

  return correlations.sort((a, b) => b.donationAmount - a.donationAmount)
}

/** Where the named donors come from, in a sentence. '' when that is not on record. */
export const donorSample = ({ receiptsRead }) => {
  const parts = [[receiptsRead?.people, receiptsRead?.organizations ? 'people and organizations' : 'people'], [receiptsRead?.committees, 'other political committees']].filter(([n]) => n > 0)
    .map(([n, whom]) => `the ${n === 1 ? 'one largest contribution' : `${n} largest contributions`} from ${whom}`)
  return parts.length ? `They are taken from ${parts.join(' and ')} to the main campaign committee. What its own other committees passed on to it is left out.` : ''
}

// Format currency for display
export const formatCurrency = (amount) => {
  if (!amount) return '$0'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(amount)
}
