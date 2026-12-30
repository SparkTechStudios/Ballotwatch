import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { getMemberDetails } from '../services/congress'
import { getAllTermsForMember } from '../services/memberTerms'
import { resolveMemberImageUrl, handleMemberPhotoError } from '../utils/memberImage'
import { parsePhotoAttribution } from '../utils/photoAttribution'
import { toStateAbbr, toStateName } from '../utils/states'
import { BILL_CONGRESS_MIN } from '../utils/congressUtil'
import { donorSample, getDonationsByPoliticianName, formatCurrency, getMoneyVotesCorrelation, yearLeft } from '../services/donations'
import { getIndustryBreakdown, formatCurrency as formatCompact } from '../data/industryMap'
import { getMemberDashboardData } from '../services/supabaseVotes'
import { InfoTip } from './Tooltip'
import VoteDashboard from './VoteDashboard'
import VotingPatternAnalysis from './VotingPatternAnalysis'
import VotingRecordSummary from './VotingRecordSummary'
import SponsorActivityBadge from './SponsorActivityBadge'
import SEO from './SEO'
import TellYourRep from './TellYourRep'
import { YouWroteNotes } from './YouWrote'
import { memberRef } from '../utils/tellYourRepDraft'
import { bioguideFromSegment, memberPath, parseMemberSegment } from '../../shared/memberSlug.js'
import { getMemberFaqFacts } from '../services/memberRecord'
import { memberTallySentence, memberFaq } from '../../shared/memberFaq.js'
import { ordinalCongress, partyLetter, recordSeatTitle, seatLine, seatOf, seatPlace } from '../../shared/memberRecord.js'
import { memberService, serviceSentence, termSpan } from '../../shared/memberService.js'
import { recordDate } from '../utils/recordDate.js'
import { sharePhrase } from '../../shared/percent.js'
import '../styles/PoliticianDetail.css'
import { useSeatedCongress } from '../utils/useSeatedCongress'
import Term, { InfoDot } from './Term'

// Same feature flag as the BillsPage filter pills: both surfaces depend on
// the same sponsor data being persisted by migration 006 + Phase A backfill.
const SHOW_SPONSOR_FILTER = import.meta.env.VITE_BILLS_SHOW_SPONSOR_FILTER === 'true'

function PoliticianDetail() {
  const { bioguideId: routeSegment } = useParams()
  // The path segment is "P000197-nancy-pelosi" (or a bare id): the bioguide id is the part before the slug.
  const bioguideId = bioguideFromSegment(routeSegment)
  const navigate = useNavigate()

  const [member, setMember] = useState(null)
  const [careerTerms, setCareerTerms] = useState([])
  const [donations, setDonations] = useState(null)
  const [industryData, setIndustryData] = useState([])
  const [correlationData, setCorrelationData] = useState([])
  const [loading, setLoading] = useState(true)
  const [donationsLoading, setDonationsLoading] = useState(true)
  const [error, setError] = useState(null)
  const [imageError, setImageError] = useState(false)
  const [faqFacts, setFaqFacts] = useState(null)
  const congress = useSeatedCongress()

  // Tally sentence and FAQ: the same text as the server's FAQPage JSON-LD.
  useEffect(() => {
    let active = true
    setFaqFacts(null)
    getMemberFaqFacts(bioguideId)
      .then((facts) => { if (active) setFaqFacts(facts) })
      .catch((err) => console.warn('[PoliticianDetail] Tally unavailable:', err.message))
    return () => { active = false }
  }, [bioguideId, congress])

  // Read again when a new Congress begins, behind the page: a letter that is
  // being written stays. Answers can come in any order, or not at all, so the
  // page shows the newest one it got for this member.
  const wanted = useRef(null)
  const asked = useRef(0)
  const shown = useRef({ id: null, question: 0 })
  useEffect(() => {
    wanted.current = bioguideId
    fetchMemberData(bioguideId)
    return () => { wanted.current = null }
  }, [bioguideId, congress])

  const fetchMemberData = async (id) => {
    const question = asked.current += 1
    const isShown = () => shown.current.id === id
    try {
      setError(null)
      setLoading(!isShown())
      const [memberData, termRows] = await Promise.all([
        getMemberDetails(id),
        getAllTermsForMember(id),
      ])
      if (wanted.current !== id || (isShown() && shown.current.question > question)) return
      shown.current = { id, question }
      setMember(memberData)
      setCareerTerms(termRows)
      setError(null)
      setLoading(false)
      fetchDonations(memberData, question)
    } catch (err) {
      console.error('[PoliticianDetail] Error loading member:', err)
      if (wanted.current !== id || isShown() || asked.current !== question) return
      setError('We could not load this profile. Try again.')
      setLoading(false)
    }
  }

  const getTermsArray = (terms) => {
    if (Array.isArray(terms)) return terms
    if (Array.isArray(terms?.item)) return terms.item
    return []
  }

  const donationsAnswer = useRef(null)
  const fetchDonations = async (memberData, question) => {
    // Another member is on the page by now, or this one was read again, and only the last answer counts.
    const { id } = shown.current
    const isGone = () => shown.current.question !== question
    try {
      setDonationsLoading(true)
      // Nothing of the member before stays beside this one.
      setDonations(null)
      setIndustryData([])
      setCorrelationData([])
      const displayName = memberData.directOrderName || memberData.invertedOrderName || `${memberData.firstName} ${memberData.lastName}`
      const rawState = memberData.state || getTermsArray(memberData.terms)[0]?.state
      const state = toStateAbbr(rawState)
      donationsAnswer.current = getDonationsByPoliticianName(displayName, state, { left: yearLeft(memberData) })
      const donationsData = await donationsAnswer.current
      if (isGone()) return
      setDonations(donationsData)

      if (donationsData?.donors?.length > 0) {
        const breakdown = getIndustryBreakdown(donationsData.donors)
        setIndustryData(breakdown)
        try {
          const dashData = await getMemberDashboardData(id)
          if (dashData?.votes && dashData.votes.length > 0) {
            const votes = dashData.votes
            const bills = votes.map(v => v.bills).filter(Boolean)
            const corr = await getMoneyVotesCorrelation(breakdown, votes, bills)
            if (!isGone()) setCorrelationData(corr)
          }
        } catch (err) {
          console.warn('[PoliticianDetail] Correlation data unavailable:', err.message)
        }
      }
    } catch (err) {
      console.error('[PoliticianDetail] Error fetching donations:', err)
    } finally {
      if (!isGone()) setDonationsLoading(false)
    }
  }

  const partyShort = (party) => {
    if (!party) return ''
    const p = party.toLowerCase()
    if (p.startsWith('d') || p.includes('democrat')) return 'Democrat'
    if (p.startsWith('r') || p.includes('republican')) return 'Republican'
    return 'Independent'
  }

  const getCurrentTerm = (terms) => {
    const termsArray = getTermsArray(terms)
    if (termsArray.length === 0) return null
    return [...termsArray].sort((a, b) => (b.startYear || 0) - (a.startYear || 0))[0]
  }

  const yearFromDate = (value) => {
    if (!value) return null
    const match = String(value).match(/^(\d{4})/)
    return match ? Number(match[1]) : null
  }

  const formatChamberName = (value) => {
    const chamberValue = String(value || '').toLowerCase()
    if (chamberValue.includes('senate')) return 'Senate'
    if (chamberValue.includes('house') || chamberValue.includes('representative')) return 'House'
    return value || ''
  }

  const getTermCongress = (term) => {
    const explicitCongress = Number(term.congress)
    if (Number.isInteger(explicitCongress)) return explicitCongress
    return null
  }

  const formatCoverageDate = (value) => {
    return recordDate(value) || null
  }

  if (loading) {
    return (
      <div className="pol-loading">
        <div className="loading-spinner"></div>
        <p>Loading profile</p>
      </div>
    )
  }

  if (error || !member) {
    return (
      <div className="pol-error">
        <div className="error-message">{error || 'Member not found'}</div>
        <button type="button" className="pol-back-button btn-outline" onClick={() => navigate('/members')}>
          Back to members
        </button>
      </div>
    )
  }

  const imageUrl = resolveMemberImageUrl(bioguideId, member.depiction?.imageUrl)
    || `https://www.congress.gov/img/member/${bioguideId.toLowerCase()}.jpg`
  const memberTermsArray = getTermsArray(member.terms)
  const currentTerm = getCurrentTerm(member.terms)
  const displayName = member.directOrderName || member.invertedOrderName || `${member.firstName} ${member.lastName}`
  const party = member.partyHistory?.[0]?.partyName || member.party
  // Our own dated terms say who serves (shared/memberService.js). While they
  // cannot, the seat comes from Congress.gov, and nothing claims either way.
  const service = memberService(careerTerms, new Date(), careerTerms.lastVote)
  const { chamber, state: stateAbbr, district } = seatOf({
    chamber: formatChamberName(currentTerm?.chamber).toLowerCase(),
    state: toStateAbbr(member.state || currentTerm?.stateCode),
    // District lines belong to one Congress.
    district: Number(currentTerm?.congress) === service.seated ? currentTerm.district : null,
  }, service)
  const seat = { chamber, state: stateAbbr, district, service }
  // A member of the House who runs for the Senate raises the money there.
  const raceElsewhere = chamber && donations?.candidate?.office && donations.candidate.office.toLowerCase() !== chamber && donations.candidate.office
  const namedTotal = industryData.reduce((sum, sector) => sum + sector.totalAmount, 0)
  // The chamber and its Congress come from the same place.
  const seatCongress = service.status === 'unknown' ? currentTerm?.congress ?? service.seat?.congress : service.seat.congress
  const termCount = memberTermsArray.length
  const photoAttribution = parsePhotoAttribution(member.depiction?.attribution)

  const serving = service.status === 'serving'
  // Nobody can write to somebody who left. When our terms do not say,
  // Congress.gov may, for the Congress that sits now.
  const hasOffice = serving || (service.status === 'unknown' && !service.awaiting
    && Boolean(member.currentMember) && Number(currentTerm?.congress) === service.seated)

  // The seat is named in the line above it, so this says only how long.
  const standfirst = serviceSentence(service)
    || (careerTerms.unread ? `We could not check just now whether ${displayName} is in office.` : '')
  // "since 2019", "1993 to 2025, since 2026", "1995 to 2026"
  const inOffice = service.status === 'unknown' ? '' : [...service.earlier, { start: service.since, end: service.until }]
    .map(({ start, end }) => [yearFromDate(start), yearFromDate(end)])
    .map(([from, to]) => (!to ? `since ${from}` : from === to ? `${from}` : `${from} to ${to}`))
    .join(', ')

  // Build tenure timeline from per-Congress history when available, with the
  // Congress.gov member terms as a fallback for local/offline data.
  const buildTenureTimeline = () => {
    const sourceTerms = careerTerms.length > 0 ? careerTerms : memberTermsArray
    if (!sourceTerms || sourceTerms.length === 0) return []

    const normalized = sourceTerms.map((term) => {
      const congress = getTermCongress(term)
      const chamberName = formatChamberName(term.chamber)
      const party = partyLetter(term.caucus || term.party)
      const place = seatPlace({ chamber: chamberName.toLowerCase(), state: term.state || term.stateCode, district: term.district })
      const note = [chamberName, party, place].filter(Boolean).join(' · ')

      return {
        // Congress.gov has years only, and none for a term that runs.
        years: term.term_start ? termSpan(term, service) : term.endYear ? `${term.startYear} to ${term.endYear}` : '',
        congress,
        chamber: chamberName,
        note,
        termStart: term.term_start || `${term.startYear || ''}`,
        isCurrent: serving && term === service.seat,
        endYear: term.endYear,
      }
    })
      .filter((term) => {
        if (term.congress) return term.congress >= BILL_CONGRESS_MIN
        return !term.endYear || term.endYear >= 2001
      })
      .sort((a, b) => {
        if (a.congress !== b.congress) return (a.congress || 0) - (b.congress || 0)
        return String(a.termStart).localeCompare(String(b.termStart))
      })

    return normalized
  }

  // Keep the slug the server redirected to; only build one when the visit was by bare id.
  const seoPath = parseMemberSegment(routeSegment)?.slug ? `/politician/${routeSegment}` : memberPath(bioguideId, displayName)
  const tallySentence = faqFacts ? memberTallySentence(faqFacts, { plain: true }) : ''
  const faq = faqFacts ? memberFaq(faqFacts, { plain: true }) : []
  const tenureItems = buildTenureTimeline()

  return (
    <div className="pol">
      <SEO
        title={`${displayName} Voting Record`}
        description={`View ${displayName}'s congressional voting record, sponsored legislation, and campaign finance data.`}
        path={seoPath}
        schema={{
          '@type': 'Person',
          name: displayName,
          ...(serving && {
            jobTitle: `U.S. ${recordSeatTitle(seat)}`,
            affiliation: {
              '@type': 'GovernmentOrganization',
              name: 'United States Congress'
            },
          }),
          memberOf: { '@type': 'Organization', name: party },
          ...(member.depiction?.imageUrl && { image: member.depiction.imageUrl })
        }}
      />

      {/* MASTHEAD: the member, on the sky */}
      <header className="pol-masthead sky sky-plain">
        <div className="pol-photo-wrap">
          {!imageError ? (
            <img
              src={imageUrl}
              alt={displayName}
              className="pol-photo"
              onError={(e) => handleMemberPhotoError(e, bioguideId, () => setImageError(true))}
            />
          ) : (
            <div className="pol-photo-placeholder">
              <span>{displayName.split(' ').map(n => n[0]).join('').slice(0, 2)}</span>
            </div>
          )}
        </div>
        <div className="pol-lede">
          <h1 className="pol-name">{displayName}</h1>
          <p className="pol-kicker">{seatLine(seat, toStateName)}{party && <span className="pol-party"><span> · </span>{partyShort(party)}<InfoDot id="party" /></span>}</p>
          {standfirst && <p className="pol-standfirst">{standfirst}</p>}
          <div className="pol-actions">
            <Link to={`${seoPath}/record`} className="pol-action-btn btn-primary">
              Record in 60 seconds
            </Link>
            {hasOffice && member.officialWebsiteUrl && (
              <a href={member.officialWebsiteUrl} target="_blank" rel="noopener noreferrer" className="pol-action-btn btn-outline">
                Official website
              </a>
            )}
            {member.url && (
              <a href={member.url} target="_blank" rel="noopener noreferrer" className="pol-action-btn btn-outline">
                Congress.gov
              </a>
            )}
          </div>
        </div>
      </header>

      <div className="pol-intro">
        <div className="pol-say">
          {tallySentence && <p className="pol-tally">{tallySentence}</p>}
          {SHOW_SPONSOR_FILTER && bioguideId && (
            <SponsorActivityBadge bioguideId={bioguideId} />
          )}
          <YouWroteNotes member={bioguideId} />
          <TellYourRep
            offered={hasOffice}
            context={{
              kind: 'member',
              ref: memberRef(bioguideId),
              label: displayName,
              href: seoPath,
            }}
            members={[{
              bioguideId,
              name: displayName,
              lastName: member.lastName,
              chamber,
              state: stateAbbr,
              district,
              officialWebsiteUrl: member.officialWebsiteUrl,
              phone: member.addressInformation?.phoneNumber,
            }]}
          />
        </div>
        <dl className="pol-meta-grid">
          {chamber && (
            <div>
              <dt><Term id="chamber">Chamber</Term></dt>
              <dd>{chamber === 'senate' ? 'Senate' : 'House of Representatives'}{seatCongress ? `, ${ordinalCongress(seatCongress)} Congress` : ''}</dd>
            </div>
          )}
          <div>
            <dt>State</dt>
            <dd>{toStateName(stateAbbr)}{stateAbbr ? ` (${seatPlace(seat)})` : null}{district ? <InfoDot id="district" /> : null}</dd>
          </div>
          {(inOffice || termCount > 0) && (
            <div>
              <dt>In office</dt>
              <dd>{[capitalized(inOffice), termCount > 0 && `${termCount} term${termCount !== 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</dd>
            </div>
          )}
          {member.birthYear && (
            <div>
              <dt>Born</dt>
              <dd>{member.birthYear}</dd>
            </div>
          )}
          {hasOffice && member.addressInformation?.officeAddress && (
            <div>
              <dt>Office</dt>
              <dd>{member.addressInformation.officeAddress}</dd>
            </div>
          )}
          {hasOffice && member.addressInformation?.phoneNumber && (
            <div>
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${member.addressInformation.phoneNumber}`} className="pol-meta-link">
                  {member.addressInformation.phoneNumber}
                </a>
              </dd>
            </div>
          )}
        </dl>
      </div>

      <VotingRecordSummary
        bioguideId={bioguideId}
        party={party}
        displayName={displayName}
      />

      {/* VOTING PATTERN ANALYSIS: near the top, before the long vote history. */}
      <section className="pol-editorial pol-analysis-top">
        <VotingPatternAnalysis member={{ ...member, bioguideId, state: stateAbbr, district, chamber, party }} donations={donations} donationsAnswer={donationsAnswer} />
      </section>

      {/* TENURE TIMELINE */}
      {tenureItems.length > 0 && (
        <section className="pol-editorial">
          <h2 className="pol-section-title">Congress History</h2>
          <p className="pol-section-label">
            {tenureItems.length} record{tenureItems.length !== 1 ? 's' : ''} of service since 2001 <InfoDot id="congressNumber" />
          </p>
          <div className="pol-tenure-grid">
            {tenureItems.map((t, i) => (
              <div key={`${t.congress || t.years}-${i}`} className={`pol-tenure-item ${t.isCurrent ? '' : 'pol-tenure-past'}`}>
                {t.years && <div className="pol-tenure-year">{capitalized(t.years)}</div>}
                <div className="pol-tenure-title">{t.congress ? `${ordinalCongress(t.congress)} Congress` : t.chamber}</div>
                <div className="pol-tenure-note">{t.isCurrent ? 'Current term' : t.note || t.chamber}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* VOTES */}
      <section className="pol-editorial">
        <h2 className="pol-section-title">How They Voted <InfoDot id="rollCall" /></h2>
        <VoteDashboard bioguideId={bioguideId} />
      </section>

      {/* CAMPAIGN FINANCE */}
      <section className="pol-editorial">
        <h2 className="pol-section-title">Where The Money Comes From</h2>
        <p className="pol-section-label">
          <Term id="campaignFinance">Campaign finance</Term>{raceElsewhere && ` · Race for the ${raceElsewhere}`} · {donations?.cycle ? `${donations.cycle} election cycle` : 'most recent election cycle'}
        </p>
        {donationsLoading ? (
          <div className="pol-section-loading">
            <div className="loading-spinner"></div>
            <p>Loading campaign finance data</p>
          </div>
        ) : donations ? (
          <div className="pol-money-grid">
            <div className="pol-money-summary">
              <div className="pol-money-big-number">
                {donations.totalRaised == null ? 'Unavailable' : formatCurrency(donations.totalRaised)}
              </div>
              <div className="pol-money-big-label">
                Total raised{formatCoverageDate(donations.coverageEndDate) ? ` · through ${formatCoverageDate(donations.coverageEndDate)}` : ''}
              </div>
              <div className="pol-money-splits">
                {donations.individualTotal > 0 && (
                  <div className="pol-money-split">
                    <div className="pol-money-split-v">{formatCurrency(donations.individualTotal)}</div>
                    <div className="pol-money-split-l">From individuals</div>
                  </div>
                )}
                {donations.pacTotal > 0 && (
                  <div className="pol-money-split">
                    <div className="pol-money-split-v">{formatCurrency(donations.pacTotal)}</div>
                    <div className="pol-money-split-l">From <Term id="pac">PACs</Term></div>
                  </div>
                )}
                {donations.totalSpent > 0 && (
                  <div className="pol-money-split">
                    <div className="pol-money-split-v">{formatCurrency(donations.totalSpent)}</div>
                    <div className="pol-money-split-l">Spent this cycle</div>
                  </div>
                )}
                {donations.cashOnHand > 0 && (
                  <div className="pol-money-split">
                    <div className="pol-money-split-v">{formatCurrency(donations.cashOnHand)}</div>
                    <div className="pol-money-split-l"><Term def="Money the campaign still has in the bank, not yet spent." label="Cash on hand">Cash on hand</Term></div>
                  </div>
                )}
              </div>
            </div>
            {donations.dataUnavailable && <p className="pol-no-data">Who gave could not be read just now. Load the page again in a moment.</p>}
            {namedTotal > 0 && (
              <div className="pol-industry-list">
                <h3 className="pol-rail-h3">The Largest Named Donors, By Industry</h3>
                <p className="pol-rail-note">
                  The {donations.donors.length} donors with the most under one name, {formatCompact(namedTotal)} together: a part of the total. {donorSample(donations)} The industry is our own estimate, from the employer and the occupation that a person reported and from the name of a committee. Each share is of that {formatCompact(namedTotal)}.
                </p>
                {industryData.map((sector, i) => {
                  const max = industryData[0]?.totalAmount || 1
                  const widthPct = sector.totalAmount > 0 ? Math.max((sector.totalAmount / max) * 100, 2) : 0
                  return (
                    <div key={i} className="pol-ind-row">
                      <div className="pol-ind-label">{sector.industry === 'Other' ? 'No industry found' : sector.industry}</div>
                      <div className="pol-ind-bar"><div className="pol-ind-fill" style={{ width: `${widthPct}%` }}></div></div>
                      <div className="pol-ind-amount">{formatCompact(sector.totalAmount)}, {sharePhrase(sector.totalAmount, namedTotal)}</div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <p className="pol-no-data">Campaign finance data is not available for this member.</p>
        )}

        {/* MONEY-VOTES CORRELATION */}
        {correlationData.length > 0 && (
          <div className="pol-correlation-block">
            <h3 className="pol-correlation-h3">
              <InfoTip text="How often this member voted yes on bills in the same topic as an industry that gave to their campaign. It shows overlap only; it does not prove the money caused the vote.">Money and votes</InfoTip>
            </h3>
            <div className="pol-correlation-grid">
              {correlationData.map((corr, i) => (
                <div key={i} className="pol-correlation-card">
                  <div className="pol-correlation-industry">{corr.industry}</div>
                  <div className="pol-correlation-stats">
                    <span className="pol-correlation-donated">{formatCompact(corr.donationAmount)} donated</span>
                    <span className="pol-correlation-votes">
                      Voted yes {corr.yeaPercent}% on {corr.billsVotedOn} related bill{corr.billsVotedOn !== 1 ? 's' : ''}
                    </span>
                  </div>
                  <div className="pol-correlation-bar"><div className="pol-correlation-fill" style={{ width: `${corr.yeaPercent}%` }}></div></div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TOP DONORS */}
        {donations?.donors && donations.donors.length > 0 && (
          <div className="pol-donors-block">
            <h3 className="pol-correlation-h3"><Term def="Donations big enough that the campaign had to report who gave them to the FEC (generally over $200)." label="Largest itemized receipts">The Largest By Name</Term></h3>
            <p className="pol-rail-note">Each amount is everything under that name in those contributions.</p>
            <div className="pol-donors-list">
              {donations.donors.slice(0, 10).map((donor, i) => (
                <div key={i} className="pol-donor-row">
                  <div className="pol-donor-info">
                    <span className="pol-donor-name">{donor.name}</span>
                    {donor.entityType && donor.entityType !== 'IND' && (
                      <span className={`pol-donor-entity entity-${donor.entityType.toLowerCase()}`}>
                        {{ COM: 'PAC', PAC: 'PAC', CCM: 'Campaign committee', PTY: 'Party committee' }[donor.entityType] || 'Organization'}
                      </span>
                    )}
                    {donor.employer && <span className="pol-donor-employer">{donor.employer}</span>}
                  </div>
                  <span className="pol-donor-amount">{formatCurrency(donor.totalAmount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {/* The source, also when nobody is named. */}
        {donations?.candidate?.id && (
          <div className="pol-fec-source">
            <p>
              Candidate totals include all authorized committees.
              {donations.donors?.length > 0 && ' This list adds up, by name, the largest itemized contributions to the principal committee; a contributor’s employer is self-reported context, not a corporate contribution.'}
            </p>
            <a href={`https://www.fec.gov/data/candidate/${donations.candidate.id}/`} target="_blank" rel="noopener noreferrer" className="pol-fec-link">
              View full FEC records
            </a>
            <InfoDot id="fec" />
          </div>
        )}
      </section>

      {faq.length > 0 && (
        <section className="pol-editorial pol-faq" aria-labelledby="pol-faq-h">
          <h2 className="pol-section-title" id="pol-faq-h">Questions About {faqFacts.name}</h2>
          {faq.map(({ q, a }) => (
            <div key={q} className="pol-faq-item">
              <h3>{q}</h3>
              <p>{a}</p>
            </div>
          ))}
        </section>
      )}

      {photoAttribution && (
        <div className="pol-photo-attribution">
          Photo:{' '}
          {photoAttribution.href ? (
            <a href={photoAttribution.href} target="_blank" rel="noopener noreferrer">
              {photoAttribution.text}
            </a>
          ) : photoAttribution.text}
        </div>
      )}
    </div>
  )
}

const capitalized = (text) => text.charAt(0).toUpperCase() + text.slice(1)

export default PoliticianDetail
