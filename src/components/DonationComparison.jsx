import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import SEO from './SEO'
import { getDonationsByPoliticianName } from '../services/donations'
import { typedMember } from '../services/typedMember'
import { getIndustryBreakdown, formatCurrency } from '../data/industryMap'
import '../styles/DonationComparison.css'
import Term from './Term'
import { recordDate } from '../utils/recordDate.js'
import { sharePhrase } from '../../shared/percent.js'
import { toStateName } from '../utils/states'

const racesFor = ({ office, state, district }) => {
  const place = office === 'President' ? '' : [toStateName(state) || state, office === 'House' && Number(district) > 0 && `District ${Number(district)}`].filter(Boolean).join(', ')
  return [office, place].filter(Boolean).join(', ')
}

// Which race, because two people can have one name. The two totals can be of different elections, so each says which one it is for.
function Raised({ data }) {
  const through = recordDate(data.coverageEndDate)
  const isKnown = data.totalRaised != null
  return (
    <>
      {data.candidate?.office && <span className="comparison-when">{racesFor(data.candidate)}</span>}
      <span className="comparison-total">{isKnown ? formatCurrency(data.totalRaised) : 'Total not available'}</span>
      {data.cycle && (
        <span className="comparison-when">
          {isKnown ? 'raised in' : 'for'} the {data.cycle} election cycle{isKnown && through ? `, through ${through}` : ''}
        </span>
      )}
    </>
  )
}

const gaveTogether = (data) => (data?.donors || []).reduce((sum, donor) => sum + donor.totalAmount, 0)
const amountOf = (data, amount) => isUnread(data) ? 'No data' : amount > 0 ? `${formatCurrency(amount)}, ${sharePhrase(amount, gaveTogether(data))}` : 'None'
const isUnread = (data) => !data || Boolean(data.dataUnavailable)
const counted = (data) => isUnread(data) ? 'no data' : data.donors?.length ? `${data.donors.length} donor${data.donors.length === 1 ? '' : 's'}` : 'no named donors'

// Why nobody can be looked up under a typed name, or nothing.
const problemWith = (typed, member) => member.member ? `“${typed}” can be more than one person. Type “${member.member}” for the member of Congress. For somebody else, add the middle name.`
  : member.isSeveral ? `“${typed}” can be more than one person. Type a first and a last name.`
  : member.isUnread ? 'We could not look up who that is just now. Try again in a moment.' : ''

function DonationComparison() {
  const navigate = useNavigate()
  const [nameA, setNameA] = useState('')
  const [nameB, setNameB] = useState('')
  const [dataA, setDataA] = useState(null)
  const [dataB, setDataB] = useState(null)
  const [industryA, setIndustryA] = useState([])
  const [industryB, setIndustryB] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const handleCompare = async () => {
    if (!nameA.trim() || !nameB.trim()) return

    setLoading(true)
    setError(null)

    try {
      const typed = [nameA.trim(), nameB.trim()]
      const members = await Promise.all(typed.map(typedMember))
      const problems = [...new Set(members.map((member, i) => problemWith(typed[i], member)).filter(Boolean))]
      if (problems.length) {
        setDataA(null)
        setDataB(null)
        setIndustryA([])
        setIndustryB([])
        setError(problems.join(' '))
        return
      }
      const [resultA, resultB] = await Promise.all(members.map(({ name, state = '' }, i) => getDonationsByPoliticianName(name || typed[i], state)))

      setDataA(resultA)
      setDataB(resultB)

      if (resultA?.donors) setIndustryA(getIndustryBreakdown(resultA.donors))
      else setIndustryA([])

      if (resultB?.donors) setIndustryB(getIndustryBreakdown(resultB.donors))
      else setIndustryB([])

      if (!resultA && !resultB) {
        setError('No campaign finance data found for either member.')
      }
    } catch (err) {
      setError('We could not load the comparison. Try again.')
      console.error('[DonationComparison] Error:', err)
    } finally {
      setLoading(false)
    }
  }

  // Get all unique industries across both politicians
  const allIndustries = [...new Set([
    ...industryA.map(s => s.industry),
    ...industryB.map(s => s.industry),
  ])].filter(i => !['Retired', 'Self-Employed', 'Not Disclosed'].includes(i))

  const getAmount = (breakdown, industry) => {
    const sector = breakdown.find(s => s.industry === industry)
    return sector?.totalAmount || 0
  }

  const maxAmount = Math.max(
    ...allIndustries.map(i => Math.max(getAmount(industryA, i), getAmount(industryB, i))),
    1
  )

  return (
    <div className="donation-comparison">
      <SEO
        title="Compare Campaign Funding"
        description="Compare campaign finance data between two members of Congress. See which industries fund each."
        path="/compare"
      />

      <h1>Compare Campaign Funding</h1>
      <p className="comparison-subtitle">
        See which industries give money to each member's campaign (<span style={{ whiteSpace: 'nowrap' }}><Term id="campaignFinance">campaign finance</Term>).</span> Enter two names to compare.
      </p>

      <div className="comparison-inputs">
        <div className="comparison-input-group">
          <label htmlFor="compare-a">First member</label>
          <input
            id="compare-a"
            className="field"
            type="text"
            value={nameA}
            onChange={e => setNameA(e.target.value)}
            placeholder="e.g., Nancy Pelosi"
            onKeyDown={e => e.key === 'Enter' && handleCompare()}
          />
        </div>
        <span className="comparison-vs">vs</span>
        <div className="comparison-input-group">
          <label htmlFor="compare-b">Second member</label>
          <input
            id="compare-b"
            className="field"
            type="text"
            value={nameB}
            onChange={e => setNameB(e.target.value)}
            placeholder="e.g., Mitch McConnell"
            onKeyDown={e => e.key === 'Enter' && handleCompare()}
          />
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={handleCompare}
          disabled={loading || !nameA.trim() || !nameB.trim()}
        >
          {loading ? 'Comparing' : 'Compare'}
        </button>
      </div>

      {error && <p className="comparison-error">{error}</p>}

      {(dataA || dataB) && !loading && (
        <div className="comparison-results">
          <div className="comparison-header-row">
            <div className="comparison-col-label" />
            <div className="comparison-col">
              <h3>{dataA?.candidate?.name || nameA}</h3>
              {dataA && <Raised data={dataA} />}
              {!dataA && <span className="comparison-no-data">No data</span>}
            </div>
            <div className="comparison-col">
              <h3>{dataB?.candidate?.name || nameB}</h3>
              {dataB && <Raised data={dataB} />}
              {!dataB && <span className="comparison-no-data">No data</span>}
            </div>
          </div>

          {allIndustries.length > 0 && (
            <div className="comparison-about">
              <h2>The Largest Named Donors, By Industry</h2>
              <p>
                Not the whole total, only the donors with the most under one name in each campaign’s largest contributions, up to 100 from people and organizations and up to 100 from other political committees: {counted(dataA)} for the first member, {counted(dataB)} for the second. Each share is of what those donors gave together. The industry is our own estimate, from the employer and the occupation that a person reported and from the name of a committee. Who is retired, self-employed or named no employer has no row here.
              </p>
            </div>
          )}

          {allIndustries.map(industry => {
            const amtA = getAmount(industryA, industry)
            const amtB = getAmount(industryB, industry)

            return (
              <div key={industry} className="comparison-row">
                <div className="comparison-col-label">{industry === 'Other' ? 'No industry found' : industry}</div>
                <div className="comparison-col">
                  <div className="comparison-bar-track">
                    <div
                      className="comparison-bar-fill a"
                      style={{ width: `${(amtA / maxAmount) * 100}%` }}
                    />
                  </div>
                  <span className="comparison-amount"><span className="visually-hidden">{dataA?.candidate?.name || nameA}: </span>{amountOf(dataA, amtA)}</span>
                </div>
                <div className="comparison-col">
                  <div className="comparison-bar-track">
                    <div
                      className="comparison-bar-fill b"
                      style={{ width: `${(amtB / maxAmount) * 100}%` }}
                    />
                  </div>
                  <span className="comparison-amount"><span className="visually-hidden">{dataB?.candidate?.name || nameB}: </span>{amountOf(dataB, amtB)}</span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default DonationComparison
