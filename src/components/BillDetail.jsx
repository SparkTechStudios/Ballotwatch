import { useState, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { getBillDetails, getBillText, getBillActions, getBillCosponsors, getBillCommittees, getVoteTalliesFromActions, explainBillFromOfficialSummary, officialSummaryParagraphs } from '../services/congress'
import { getBillDisplayTitle, formatBillId } from '../utils/billTitle'
import { copyTextToClipboard } from '../utils/clipboard'
import { measure } from '../utils/measure'
import Term, { InfoDot } from './Term'
import SEO from './SEO'
import BillRoutingPanel, { StatusPillWithSurvival } from './BillRoutingPanel'
import MethodologyModal from './MethodologyModal'
import BillWatchControl from './BillWatchControl'
import TellYourRep from './TellYourRep'
import { YouWroteNotes } from './YouWrote'
import { billIdFrom } from '../utils/sentMessages'
import { billRef, congressGovBillUrl, formatDate as formatLongDate } from '../utils/tellYourRepDraft'
import { SHOW_BILL_ALERTS } from '../config/features'
import { getPlainEnglishExplanation } from '../services/explanations'
import { explanationSourceLine } from '../../shared/explanationSource.js'
import { billStanding } from '../../shared/billStanding'
import { recordDate } from '../utils/recordDate.js'
import { useSeatedCongress } from '../utils/useSeatedCongress'
import '../styles/BillDetail.css'
import { memberPath } from '../../shared/memberSlug.js'
import { congressImageUrl, congressThumbUrl, handleMemberPhotoError } from '../utils/memberImage'

// Feature flag (per outside-voice D16). Off by default. Gates:
//  - "Where this bill goes" section
//  - Smart status pill survival popover (default pill stays a plain label)
const SHOW_ROUTING_PANEL = import.meta.env.VITE_BILLS_SHOW_ROUTING_PANEL === 'true'

// The newest steps that show before "Show more".
const ACTIONS_SHOWN = 5

const STATUS = {
  law: { label: 'Became law', cls: 'status-enacted', term: 'enacted' },
  vetoed: { label: 'Vetoed by the President', cls: 'status-progress', term: 'veto' },
  failed: { label: 'Failed', cls: 'status-progress' },
  both: { label: 'Passed House and Senate', cls: 'status-passed-both', term: 'passedBoth' },
  passedHouse: { label: 'Passed House', cls: 'status-passed', term: 'passed' },
  passedSenate: { label: 'Passed Senate', cls: 'status-passed', term: 'passed' },
  reportFiled: { label: 'Report filed', cls: 'status-progress' },
  committee: { label: 'In committee', cls: 'status-committee', term: 'committee' },
  introduced: { label: 'Introduced', cls: 'status-introduced', term: 'introduced' },
  progress: { label: 'In progress', cls: 'status-progress' },
}

// Congress.gov writes "Sen. Cruz, Ted [R-TX]". The seat is printed once, as
// its own word beside the name (district kept).
export function nameAndSeat(person) {
  const full = person?.fullName || `${person?.firstName || ''} ${person?.lastName || ''}`.trim()
  const m = full.match(/^(.*?)\s*\[([A-Z]{1,3}-[A-Z]{2}(?:-[^\]]*)?)\]\s*$/)
  return m ? { name: m[1], seat: m[2] } : { name: full, seat: '' }
}

function Face({ id, size, big = false }) {
  return (
    <img
      className="bill-face" src={big ? congressImageUrl(id) : congressThumbUrl(id)} width={size} height={size} alt="" loading="lazy"
      onError={(e) => handleMemberPhotoError(e, id, (img) => { img.style.visibility = 'hidden' })}
    />
  )
}

// A first paragraph this short is set large, as the answer to "what is it?".
const LEAD_CHARS = 320

// How much of a long official summary shows before "Show the full summary".
const SUMMARY_PREVIEW_CHARS = 1200

// Returns { shown, clamped }. `clamped` is true whenever the full text is
// longer than the preview, open or not, so the toggle stays on the page.
// A cut lands on a paragraph break, or on a sentence end inside a paragraph
// that is itself longer than the preview.
export function clampProse(paragraphs, { clamp }) {
  const total = paragraphs.reduce((n, p) => n + p.length, 0)
  const long = total > SUMMARY_PREVIEW_CHARS * 1.5
  if (!long || !clamp) return { shown: paragraphs, clamped: long }
  const shown = []
  let used = 0
  for (const p of paragraphs) {
    if (used + p.length <= SUMMARY_PREVIEW_CHARS) {
      shown.push(p)
      used += p.length
      continue
    }
    if (shown.length === 0) {
      const head = p.slice(0, SUMMARY_PREVIEW_CHARS)
      const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('; '))
      shown.push(end > 200 ? head.slice(0, end + 1) : head)
    }
    break
  }
  return { shown, clamped: true }
}

function BillDetail() {
  const [summaryOpen, setSummaryOpen] = useState(false)
  const { congress, billType, number } = useParams()
  const seatedCongress = useSeatedCongress()
  const navigate = useNavigate()

  const [bill, setBill] = useState(null)
  const [textVersions, setTextVersions] = useState([])
  const [{ actions, count }, setActions] = useState({ actions: [], count: 0 })
  const [{ cosponsors, complete: haveAllCosponsors }, setCosponsors] = useState({ cosponsors: [], complete: true })
  const [committees, setCommittees] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [voteTallies, setVoteTallies] = useState([])
  const [talliesLoading, setTalliesLoading] = useState(false)
  const [showAllCosponsors, setShowAllCosponsors] = useState(false)
  const [showAllActions, setShowAllActions] = useState(false)

  const [aiExplanation, setAiExplanation] = useState(null)
  const [aiLoading, setAiLoading] = useState(false)
  const [shareLabel, setShareLabel] = useState('Share')
  const [methodologyAnchor, setMethodologyAnchor] = useState(null)

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/s/bill/${congress}/${billType}/${number}`
    const shareTitle = `${billType.toUpperCase()}. ${number} · BallotWatch`
    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, url: shareUrl })
        measure('bill_shared', { bill: billIdFrom(congress, billType, number), channel: 'native' })
        return
      } catch (err) {
        if (err?.name === 'AbortError') return
      }
    }

    const copied = await copyTextToClipboard(shareUrl)
    if (copied) measure('bill_shared', { bill: billIdFrom(congress, billType, number), channel: 'copy' })
    setShareLabel(copied ? 'Link copied' : 'Copy failed')
    setTimeout(() => setShareLabel('Share'), 2000)
  }

  useEffect(() => {
    fetchBillData()
  }, [congress, billType, number])

  useEffect(() => {
    if (!bill) return
    let cancelled = false
    setAiLoading(true)
    setAiExplanation(null)
    const officialSummaryHtml = bill.summaries?.at(-1)?.text || ''
    const title = getBillDisplayTitle(bill, billType, number)
    // The AI explanation written from the bill's own text comes first. When
    // there is none (no text published yet, or the service is down), show the
    // official CRS summary instead. Nothing is ever written from the title.
    getPlainEnglishExplanation({ congress, billType, number })
      .then((plain) => {
        if (plain.status === 'ok') {
          const e = plain.explanation
          return {
            isGenerated: true,
            explanation: e.summary,
            paragraphs: [e.summary, ...(e.paragraphs || [])],
            keyPoints: e.key_points || [],
            source: e.source,
          }
        }
        return explainBillFromOfficialSummary({ congress, billType, number, title, officialSummaryHtml })
      })
      .then(result => {
        if (!cancelled) setAiExplanation(result)
      })
      .finally(() => {
        if (!cancelled) setAiLoading(false)
      })
    return () => { cancelled = true }
  }, [bill, congress, billType, number])

  const fetchBillData = async () => {
    try {
      setLoading(true)

      const [billData, textData, actionsData, cosponsorsData, committeesData] = await Promise.all([
        getBillDetails(congress, billType, number),
        getBillText(congress, billType, number),
        getBillActions(congress, billType, number),
        getBillCosponsors(congress, billType, number),
        getBillCommittees(congress, billType, number)
      ])

      setBill(billData)
      setTextVersions(textData)
      setActions(actionsData)
      setCosponsors(cosponsorsData)
      setCommittees(committeesData)
      setError(null)

      setTalliesLoading(true)
      getVoteTalliesFromActions(actionsData.actions.slice(0, 20))
        .then(tallies => setVoteTallies(tallies))
        .catch(err => console.error('Error loading vote tallies:', err))
        .finally(() => setTalliesLoading(false))
    } catch (err) {
      setError('Failed to load bill details. Please try again.')
      console.error('Error loading bill:', err)
    } finally {
      setLoading(false)
    }
  }

  const formatDate = (dateString) => {
    return recordDate(dateString)
  }

  const getStatusInfo = () => {
    if (!bill) return { label: 'Loading', cls: 'status-progress' }
    const type = billType.toLowerCase()
    const { status, next } = billStanding({
      type, title: bill.title, lastAction: bill.latestAction?.text, countInBill: bill.actions?.count, actions, count,
      isEnrolled: textVersions.some((text) => text.type === 'Enrolled Bill'), isOver: Number(congress) < seatedCongress,
    })
    const { label, cls, term } = STATUS[status]
    // H.Res. and S.Res. need one chamber, H.Con.Res. and S.Con.Res. need both, and none of them goes to the President.
    const isResolution = ['hres', 'sres', 'hconres', 'sconres'].includes(type) && cls.startsWith('status-passed')
    return { label: next ? `${label} · awaiting ${next}` : label, cls, term: isResolution ? 'resolution' : term }
  }

  const partyAbbrev = (party) => {
    if (!party) return ''
    const p = party.toLowerCase()
    if (p.startsWith('d')) return 'D'
    if (p.startsWith('r')) return 'R'
    return 'I'
  }

  if (loading) {
    return (
      <div className="bill-detail-loading">
        <div className="loading-spinner"></div>
        <p>Loading bill details…</p>
      </div>
    )
  }

  if (error || !bill) {
    return (
      <div className="bill-detail-error">
        <div className="error-message">{error || 'Bill not found'}</div>
        <button className="bill-back-button btn-primary" onClick={() => navigate('/bills')}>Back to bills</button>
      </div>
    )
  }

  const sponsor = bill.sponsors?.[0]
  const sponsorAs = nameAndSeat(sponsor)
  const status = getStatusInfo()
  const displayTitle = getBillDisplayTitle(bill, billType, number)
  // An official summary can run to hundreds of paragraphs (H.R. 1 is one).
  // Open on the first few and let the reader ask for the rest. An AI
  // explanation is short by design and always shows whole.
  const prose = clampProse(
    aiExplanation?.paragraphs?.length ? aiExplanation.paragraphs : [aiExplanation?.explanation].filter(Boolean),
    { clamp: Boolean(aiExplanation) && !aiExplanation.isGenerated && !summaryOpen },
  )

  const latestOfficialSummary = bill.summaries?.at(-1)
  const latestOfficialParagraphs = latestOfficialSummary
    ? officialSummaryParagraphs(latestOfficialSummary.text, displayTitle)
    : []

  const latestActionText = bill.latestAction?.text
    ? `${bill.latestAction.text}${bill.latestAction.actionDate ? ` (${formatLongDate(bill.latestAction.actionDate)})` : ''}`
    : undefined
  const tellContext = {
    kind: 'bill',
    ref: billRef({ congress, billType, number }),
    billId: billIdFrom(congress, billType, number) || undefined,
    label: `${formatBillId(bill, billType, number)} (${congress}th Congress)`,
    title: displayTitle,
    sourceUrl: congressGovBillUrl(congress, billType, number) || undefined,
    href: `/bill/${congress}/${billType}/${number}`,
    result: latestActionText,
  }

  const cosponsorByParty = cosponsors.reduce((acc, c) => {
    const p = c.party?.toLowerCase()?.charAt(0) || 'i'
    const k = p === 'd' ? 'dem' : p === 'r' ? 'rep' : 'ind'
    acc[k] = (acc[k] || 0) + 1
    return acc
  }, { dem: 0, rep: 0, ind: 0 })
  // The bill itself says how many there are, also when the list stopped half way.
  const cosponsorCount = haveAllCosponsors ? cosponsors.length : bill.cosponsors?.count || cosponsors.length

  return (
    <div className="bill-detail">
      <SEO
        title={displayTitle}
        description={`${displayTitle}: ${bill.latestAction?.text || 'View bill details, sponsors, and voting history.'}`}
        path={`/bill/${congress}/${billType}/${number}`}
        schema={{
          '@type': 'Legislation',
          name: displayTitle,
          description: bill.summaries?.[0]?.text?.replace(/<[^>]+>/g, '').slice(0, 300) || displayTitle,
          legislationIdentifier: `${billType.toUpperCase()}.${number}`,
          datePublished: bill.introducedDate,
          ...(sponsor && {
            sponsor: {
              '@type': 'Person',
              name: sponsor.fullName || `${sponsor.firstName} ${sponsor.lastName}`
            }
          }),
          ...(status.term === 'enacted' && {
            legislationPassedBy: 'United States Congress'
          })
        }}
      />

      {/* MASTHEAD */}
      <header className="bill-masthead sky sky-plain sky-long">
        <h1 className="bill-masthead-title">{displayTitle}</h1>
        <div className="bill-id-row">
          <span className="bill-masthead-id">{formatBillId(bill, billType, number)}<InfoDot id="billNumber" /></span>
          <span className="bill-masthead-congress">{congress}th Congress<InfoDot id="congressNumber" label={`${congress}th Congress`} /></span>
          {SHOW_ROUTING_PANEL && committees.length > 0 ? (
            <StatusPillWithSurvival
              status={status}
              billId={`${congress}-${billType.toLowerCase()}-${number}`}
              congress={parseInt(congress, 10)}
              primaryCommitteeCode={committees[0]?.systemCode || committees[0]?.code}
              primaryCommitteeName={committees[0]?.name}
              onOpenMethodology={setMethodologyAnchor}
            />
          ) : (
            <span className="bill-status-wrap">
              <span className={`bill-status-pill ${status.cls}`}>{status.label}</span>
              {status.term && <InfoDot id={status.term} label={status.label} />}
            </span>
          )}
        </div>
        <p className="bill-masthead-byline">
          {sponsor && (
            <span>
              <Term id="sponsor">Sponsored</Term> by <Link className="bill-byline-sponsor" to={memberPath(sponsor.bioguideId, `${sponsor.firstName || ''} ${sponsor.lastName || ''}`)}>
                {sponsorAs.name}
              </Link>{' '}
              <span className="bill-byline-party">
                {sponsorAs.seat || `${partyAbbrev(sponsor.party)}${sponsor.state ? `-${sponsor.state}` : ''}`}
              </span>
            </span>
          )}
          {' '}
          {bill.introducedDate && <span><Term id="introduced">introduced</Term> {formatDate(bill.introducedDate)}</span>}
          {' '}
          {cosponsorCount > 0 && <span>with <strong>{cosponsorCount}</strong> <Term id="cosponsor">{`cosponsor${cosponsorCount !== 1 ? 's' : ''}`}</Term></span>}
          {' '}
          {bill.policyArea?.name && <span><Term id="policyArea">topic</Term> {bill.policyArea.name}</span>}
        </p>
        <div className="bill-masthead-actions">
          {textVersions[0]?.formats?.[0]?.url && (
            <a href={textVersions[0].formats[0].url} target="_blank" rel="noopener noreferrer" className="bill-action-btn btn-primary">Read full text</a>
          )}
          {bill.url && (
            <a href={bill.url} target="_blank" rel="noopener noreferrer" className="bill-action-btn btn-outline">Congress.gov</a>
          )}
          <button type="button" onClick={handleShare} className="bill-action-btn btn-outline">{shareLabel}</button>
        </div>
      </header>

      <div className="bill-layout">
        <div className="bill-main">

          {/* OFFICIAL EXPLANATION: primary content */}
          <article className="bill-ai-card">
            {/* Honest labels (audit ISSUE-005): only AI-written text is called AI.
                The Congressional Research Service summary is labeled as the
                official summary, never as an AI explanation. */}
            <h2 className="bill-ai-label">
              {aiExplanation?.isGenerated
                ? <>The Bill, In Plain English<InfoDot id="plainEnglish" /></>
                : <>The Bill, In Brief<InfoDot id="officialSummary" /></>}
            </h2>
            <div className="bill-ai-byline">
              {aiLoading
                ? ''
                : aiExplanation?.sourceUnavailable
                  ? 'Official summary not yet available · nothing guessed from the title'
                  : aiExplanation?.isGenerated
                    ? <>
                        {explanationSourceLine(aiExplanation.source)}
                        {aiExplanation.source?.url && <> <a href={aiExplanation.source.url} target="_blank" rel="noopener noreferrer">Read the text</a></>}
                      </>
                    : 'Official summary by the Congressional Research Service, Congress’s nonpartisan research office'}
            </div>
            {aiLoading && (
              <div className="bill-ai-loading">
                <span className="loading-spinner-small"></span>
                <span>Reading the bill… The first explanation of a bill takes a few seconds.</span>
              </div>
            )}
            {!aiLoading && aiExplanation && (
              <div className={`bill-ai-prose${prose.shown[0]?.length <= LEAD_CHARS ? ' has-lead' : ''}`} id="bill-explanation-prose">
                {prose.shown.map((p, i) => <p key={i}>{p}</p>)}
              </div>
            )}
            {!aiLoading && aiExplanation && prose.clamped && (
              <button
                type="button"
                className="btn-text bill-summary-more"
                aria-expanded={summaryOpen}
                aria-controls="bill-explanation-prose"
                onClick={() => setSummaryOpen((open) => !open)}
              >
                {summaryOpen ? 'Show less' : 'Show the full summary'}
              </button>
            )}
            {!aiLoading && aiExplanation?.keyPoints?.length > 0 && (
              <>
                <h3 className="bill-ai-points-title">What it does</h3>
                <ul className="bill-ai-points">
                  {aiExplanation.keyPoints.map((k, i) => <li key={i}>{k}</li>)}
                </ul>
              </>
            )}
          </article>

          {/* OFFICIAL SUMMARY: collapsed */}
          {latestOfficialParagraphs.length > 0 && aiExplanation?.isGenerated && (
            <details className="bill-summary-block">
              <summary>Show the official Congress.gov summary</summary>
              <div className="bill-summary-body">
                {latestOfficialParagraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
              </div>
            </details>
          )}

          {SHOW_BILL_ALERTS && (
            <BillWatchControl billId={`${congress}-${billType.toLowerCase()}-${number}`} />
          )}

          {/* "WHERE THIS BILL GOES": routing panel + AI narrative (behind flag) */}
          {SHOW_ROUTING_PANEL && (
            <BillRoutingPanel
              billId={`${congress}-${billType.toLowerCase()}-${number}`}
              onOpenMethodology={setMethodologyAnchor}
            />
          )}

          {/* TIMELINE OF ACTIONS */}
          {actions.length > 0 && (
            <section className="bill-editorial-section" id="actions-section">
              <h2 className="bill-section-title">What's Happened So Far<InfoDot id="latestAction" /></h2>
              <div className="bill-timeline">
                {actions.slice(0, showAllActions ? 12 : ACTIONS_SHOWN).map((action, index) => {
                  return (
                    <div key={index} className={`bill-tl-item ${index === 0 ? 'recent' : ''}`}>
                      <div className="bill-tl-date">{formatDate(action.actionDate)}</div>
                      <div className="bill-tl-text">
                        {action.text}
                        {action.actionCode && <span className="bill-tl-code">{action.actionCode}</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
              {actions.length > ACTIONS_SHOWN && (
                <button type="button" className="bill-tl-more btn-outline" aria-expanded={showAllActions} onClick={() => setShowAllActions((v) => !v)}>
                  {showAllActions ? 'Show fewer' : `Show ${Math.min(actions.length, 12) - ACTIONS_SHOWN} more`}
                </button>
              )}
            </section>
          )}
          {/* VOTE TALLIES */}
          {voteTallies.length > 0 && (
            <section className="bill-editorial-section">
              <h2 className="bill-section-title">How The House And Senate Voted<InfoDot id="rollCall" /></h2>
              <div className="bill-tally-grid">
                {voteTallies.map((tally, index) => {
                  const total = (tally.totalYea || 0) + (tally.totalNay || 0) + (tally.totalNotVoting || 0) + (tally.totalPresent || 0)
                  const yeaFlex = tally.totalYea || 0
                  const nayFlex = tally.totalNay || 0
                  const otherFlex = (tally.totalNotVoting || 0) + (tally.totalPresent || 0)
                  const passed = tally.result?.toLowerCase().includes('passed') || tally.result?.toLowerCase().includes('agreed')
                  return (
                    <div key={index} className="bill-tally-card">
                      <div className="bill-tally-chamber">{tally.chamber || 'Congress'}</div>
                      {tally.date && <div className="bill-tally-date">{formatDate(tally.date)}</div>}
                      <div className="bill-tally-counts">
                        <span><b>{tally.totalYea || 0}</b> Yes{index === 0 && <InfoDot id="yea" />}</span>
                        <span><b>{tally.totalNay || 0}</b> No{index === 0 && <InfoDot id="nay" />}</span>
                      </div>
                      <div className="bill-tally-bar">
                        <div className="bill-tally-bar-yea" style={{ flex: yeaFlex }}></div>
                        <div className="bill-tally-bar-nay" style={{ flex: nayFlex }}></div>
                        {otherFlex > 0 && <div className="bill-tally-bar-other" style={{ flex: otherFlex }}></div>}
                      </div>
                      {(tally.totalNotVoting > 0 || tally.totalPresent > 0) && (
                        <div className="bill-tally-other">{(tally.totalNotVoting || 0) + (tally.totalPresent || 0)} Other{index === 0 && <InfoDot def="Members who answered Present (there, but not voting yes or no) or did not vote at all." label="Other" glossaryLink={false} />}</div>
                      )}
                      <div className="bill-tally-result-row">
                        <span className={`bill-tally-result ${passed ? 'passed' : 'failed'}`}>{tally.result || 'N/A'}</span>
                        {index === 0 && tally.result && <InfoDot id="voteResult" label={tally.result} />}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {talliesLoading && voteTallies.length === 0 && (
            <section className="bill-editorial-section">
              <div className="bill-section-loading">
                <span className="loading-spinner-small"></span>
                <span>Loading vote results…</span>
              </div>
            </section>
          )}

          <YouWroteNotes billId={tellContext.billId} />
          <TellYourRep context={tellContext} />

          {/* WHO IS BEHIND IT */}
          {(sponsor || cosponsors.length > 0) && (
            <section className="bill-editorial-section bill-pair" aria-label="Sponsors">
              {sponsor && (
                <div className="bill-sponsor-card">
                  <h2 className="bill-pair-title"><Term id="sponsor">Sponsor</Term></h2>
                  <div className="bill-sponsor">
                    <Face id={sponsor.bioguideId} size={132} big />
                    <div>
                      <Link to={memberPath(sponsor.bioguideId, `${sponsor.firstName || ''} ${sponsor.lastName || ''}`)} className="bill-sp-name">
                        {sponsorAs.name}
                      </Link>
                      <div className="bill-sp-meta">
                        {sponsor.party} · {sponsor.state}{sponsor.district ? `-${sponsor.district}` : ''}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {cosponsors.length > 0 && (
                <div id="sponsors-section">
                  <h2 className="bill-pair-title"><Term id="cosponsor">{`Cosponsors (${cosponsorCount})`}</Term></h2>
                  {haveAllCosponsors && <ul className="bill-cosp-breakdown">
                    {cosponsorByParty.dem > 0 && <li><b className="bill-cosp-count">{cosponsorByParty.dem}</b> Democrat{cosponsorByParty.dem !== 1 ? 's' : ''}</li>}
                    {cosponsorByParty.rep > 0 && <li><b className="bill-cosp-count">{cosponsorByParty.rep}</b> Republican{cosponsorByParty.rep !== 1 ? 's' : ''}</li>}
                    {cosponsorByParty.ind > 0 && <li><b className="bill-cosp-count">{cosponsorByParty.ind}</b> Independent{cosponsorByParty.ind !== 1 ? 's' : ''}</li>}
                  </ul>}
                  <button
                    type="button"
                    className="bill-cosp-toggle btn-outline btn-sm"
                    aria-expanded={showAllCosponsors}
                    onClick={() => setShowAllCosponsors(!showAllCosponsors)}
                  >
                    {showAllCosponsors ? 'Hide list' : haveAllCosponsors ? `View all ${cosponsors.length}` : `View ${cosponsors.length} of ${cosponsorCount}`}
                  </button>
                </div>
              )}

              {showAllCosponsors && (
                <div className="bill-cosp-list">
                  {cosponsors.map((c) => {
                    const { name, seat } = nameAndSeat(c)
                    return (
                      <Link key={c.bioguideId} to={memberPath(c.bioguideId, `${c.firstName || ''} ${c.lastName || ''}`)} className="bill-cosp-item">
                        <Face id={c.bioguideId} size={56} />
                        <span><b>{name}</b> <span className="bill-cosp-item-party">{seat || partyAbbrev(c.party)}</span></span>
                      </Link>
                    )
                  })}
                </div>
              )}
            </section>
          )}

          {/* WHERE IT SITS, AND THE TEXT. The flat committee list shows only
              when the routing panel is off; "Where This Bill Goes" covers it
              otherwise. */}
          {((!SHOW_ROUTING_PANEL && (committees.length > 0 || bill.committees?.count > 0)) || textVersions.length > 0) && (
            <section className="bill-editorial-section bill-pair" aria-label="Committees and bill text">
              {!SHOW_ROUTING_PANEL && (committees.length > 0 || bill.committees?.count > 0) && (
                <div id="committees-section">
                  <h2 className="bill-pair-title"><Term id="committee">Committees</Term></h2>
                  {committees.length > 0 ? committees.map((c, i) => (
                    <div key={i} className="bill-committee-item">
                      <div className="bill-committee-name">{c.name}</div>
                      {c.chamber && <div className="bill-committee-chamber">{c.chamber}</div>}
                    </div>
                  )) : (
                    <div className="bill-committee-item">
                      <div className="bill-committee-name">Sent to {bill.committees.count} committee{bill.committees.count !== 1 ? 's' : ''} · see Congress.gov for details</div>
                    </div>
                  )}
                </div>
              )}

              {textVersions.length > 0 && (
                <div>
                  <h2 className="bill-pair-title">Bill Text</h2>
                  {textVersions.slice(0, 3).map((v, i) => (
                    <a key={i} href={v.formats?.[0]?.url || bill.url} target="_blank" rel="noopener noreferrer" className="bill-text-version">
                      <span className="bill-tv-type">{v.type || 'Full Text'}</span>
                      <span className="bill-tv-date">{formatDate(v.date)}</span>
                    </a>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Methodology modal: anchor-driven; opened by routing-panel /
          status-popover "How we compute this" links. */}
      <MethodologyModal
        open={!!methodologyAnchor}
        anchor={methodologyAnchor}
        onClose={() => setMethodologyAnchor(null)}
      />
    </div>
  )
}

export default BillDetail
