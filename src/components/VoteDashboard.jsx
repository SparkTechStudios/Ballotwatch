import { getCurrentCongress } from '../utils/congressUtil'
import { useState, useEffect, useRef } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getMemberDashboardData, getOlderVotes } from '../services/supabaseVotes'
import { getMemberVotes, explainBillFromOfficialSummary } from '../services/congress'
import { GLOSSARY_FLAT } from '../data/proceduralGlossary'
import { sayPosition, sayVote, votedWords } from '../../shared/voteWords.js'
import { buildRollCallId, officialRollCallUrl, rollCallPath } from '../../api/_lib/rollCallResult.js'
import { recordDate } from '../utils/recordDate.js'
import '../styles/VoteDashboard.css'

// ┌─────────────────────────────────────────────────────────────────────┐
// │ Procedural vote card — render conditions                            │
// │                                                                     │
// │   has roll_call.question?           render question + tooltips      │
// │   no roll_call.question?            fallback: bill.title → date     │
// │                                                                     │
// │ Future PRs will add (gated by roll_call.is_significant):            │
// │   - tactical badge between description and AI block                 │
// │   - AI narration block (.dash-explanation marginalia)               │
// │   - "Why was this explained?" methodology popover trigger           │
// │                                                                     │
// │ Storyboard: citizen scrolls voting record → sees plain-English     │
// │ question instead of "Procedural Vote" placeholder → reads or        │
// │ taps a glossary term for civics definition.                        │
// └─────────────────────────────────────────────────────────────────────┘

// Pre-compile the glossary regex array once at module load. Rebuilding
// these on every render across N visible cards is O(cards × terms) work
// per re-render — meaningful at 20+ procedural cards.
const GLOSSARY_PATTERNS = Object.entries(GLOSSARY_FLAT).map(([term, definition]) => ({
  term,
  definition,
  regex: new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'),
}))

/**
 * Inline glossary annotation for procedural question text.
 * Wraps any glossary-matched term in a tooltip-triggering span.
 * Mirrors the pattern in VotingHistory.jsx (now extracted to shared glossary).
 */
function annotateQuestion(text, activeTerm, setActiveTerm, tooltipRef) {
  if (!text) return text
  const matches = []
  for (const { term, definition, regex } of GLOSSARY_PATTERNS) {
    regex.lastIndex = 0 // reset since regex is shared across renders
    let match
    while ((match = regex.exec(text)) !== null) {
      matches.push({ start: match.index, end: match.index + match[0].length, term, original: match[0], definition })
    }
  }
  if (matches.length === 0) return text

  matches.sort((a, b) => a.start - b.start || b.end - a.end)
  const filtered = []
  let lastEnd = -1
  for (const m of matches) {
    if (m.start >= lastEnd) {
      filtered.push(m)
      lastEnd = m.end
    }
  }

  const parts = []
  let cursor = 0
  for (const m of filtered) {
    if (m.start > cursor) parts.push(text.slice(cursor, m.start))
    const key = `${m.term}-${m.start}`
    parts.push(
      <span
        key={key}
        className="glossary-term"
        role="button"
        tabIndex={0}
        aria-expanded={activeTerm === key}
        onClick={(e) => {
          e.stopPropagation()
          setActiveTerm(activeTerm === key ? null : key)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            setActiveTerm(activeTerm === key ? null : key)
          } else if (e.key === 'Escape') {
            setActiveTerm(null)
          }
        }}
      >
        {m.original}
        {activeTerm === key && (
          <span className="glossary-tooltip" ref={tooltipRef} role="tooltip">
            <strong>{m.original}</strong>
            <span>{m.definition}</span>
          </span>
        )}
      </span>
    )
    cursor = m.end
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return parts
}

/**
 * Returns a citizen-readable title for a procedural vote.
 * Fallback chain (E4 from /plan-eng-review):
 *   roll_call.question → bill.title → "Vote on {date}"
 */
function getProceduralTitle(vote) {
  const q = vote.roll_call?.question
  if (q && q.trim()) return q.trim()
  if (vote.bill?.title) return vote.bill.title
  if (vote.voted_at) {
    const date = recordDate(vote.voted_at)
    if (date) return `Vote on ${date}`
  }
  return 'Vote'
}

// Two votes on one day about the same bill can have the same question. The number tells them apart.
const rollOf = (vote) => { const roll = String(vote.roll_call_id || '').split('-').at(-1); return /^\d+$/.test(roll) ? `Roll ${roll}` : '' }

// The roll number opens our page of the vote, and next to it is the official record.
function VoteSource({ vote, date }) {
  const path = rollCallPath(vote.roll_call_id)
  const parts = [
    path ? <Link key="vote" to={path}>{rollOf(vote)}</Link> : rollOf(vote),
    date,
    vote.source_url && <a key="official" href={vote.source_url} target="_blank" rel="noopener noreferrer">Official record</a>,
  ].filter(Boolean)
  // The card around it opens the bill.
  return <span className="dash-card-date" onClick={(e) => e.target.closest('a') && e.stopPropagation()}>{parts.flatMap((part, i) => (i ? [' · ', part] : [part]))}</span>
}

function VoteDashboard({ bioguideId }) {
  const navigate = useNavigate()
  const [dashData, setDashData] = useState(null)
  // What the official record says when our own copy has nothing: getMemberVotes.
  const [official, setOfficial] = useState(null)
  const [loading, setLoading] = useState(true)
  const [visibleCount, setVisibleCount] = useState(20)
  const [expandedBill, setExpandedBill] = useState(null)
  const [billExplanations, setBillExplanations] = useState({})
  const [activeGlossaryTerm, setActiveGlossaryTerm] = useState(null)
  const tooltipRef = useRef(null)
  // containerRef scopes the outside-click handler to this component's subtree
  // so a glossary-term click inside another component (e.g. VotingHistory) on
  // the same page doesn't accidentally close (or fail to close) our tooltip.
  const containerRef = useRef(null)

  useEffect(() => {
    loadData()
  }, [bioguideId])

  // Close glossary tooltip on outside click. Scoped: only react when the
  // click happens INSIDE our subtree (so cross-component glossary clicks
  // don't pollute state).
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (!containerRef.current) return
      if (!containerRef.current.contains(e.target)) return
      if (tooltipRef.current && !tooltipRef.current.contains(e.target) && !e.target.closest('.glossary-term')) {
        setActiveGlossaryTerm(null)
      }
    }
    document.addEventListener('click', handleClickOutside)
    return () => document.removeEventListener('click', handleClickOutside)
  }, [])

  const loadData = async () => {
    setLoading(true)
    setDashData(null)
    setOfficial(null)

    // Try Supabase first
    const supaData = await getMemberDashboardData(bioguideId)

    if (supaData && !supaData.unread) {
      setDashData(supaData)
      setLoading(false)
      return
    }

    // Fall back to the official record. That our own copy could not be read is something else than a member without votes.
    const found = await getMemberVotes(bioguideId, 50).catch((err) => {
      console.error('[VoteDashboard] Fallback also failed:', err)
      return { votes: [], isUnread: true }
    })
    setOfficial({ introduced: [], ...found, isUnread: Boolean(found.isUnread || (supaData?.unread && !found.votes.length)) })
    setLoading(false)
  }

  // The next 20, and the older votes from the database once those that are here run out.
  const showMore = async () => {
    const { votes, complete, older } = dashData
    if (older === 'reading') return
    if (older !== 'unread') setVisibleCount(visibleCount + 20)
    if (complete !== false || visibleCount + 20 <= votes.length) return
    // Another member can be on the page by the time the answer comes.
    const update = (change) => setDashData((now) => (now?.votes === votes ? { ...now, ...change } : now))
    update({ older: 'reading' })
    const next = await getOlderVotes(bioguideId, votes)
    update(next?.unread ? { older: 'unread' } : { older: null, complete: next?.complete ?? true, votes: [...votes, ...(next?.votes || [])] })
  }

  const handleExpandBill = async (parsed, billTitle, index) => {
    if (expandedBill === index) {
      setExpandedBill(null)
      return
    }
    setExpandedBill(index)
    if (!billExplanations[index]) {
      const explanation = await explainBillFromOfficialSummary({
        congress: parsed?.congress,
        billType: parsed?.type,
        number: parsed?.number,
        title: billTitle,
      })
      setBillExplanations(prev => ({ ...prev, [index]: explanation }))
    }
  }

  const parseBillId = (billId) => {
    if (!billId) return null
    // Format: "119-hr-1234"
    const parts = billId.split('-')
    if (parts.length >= 3) {
      return { congress: parts[0], type: parts[1], number: parts.slice(2).join('-') }
    }
    return null
  }

  const parseBillNumber = (billNumber, congress = getCurrentCongress()) => {
    if (!billNumber) return null
    const match = billNumber.replace(/[.\s]/g, '').match(/^(HR|S|HRES|SRES|HJRES|SJRES|HCONRES|SCONRES)(\d+)$/i)
    if (match) {
      return { type: match[1].toLowerCase(), number: match[2], congress }
    }
    return null
  }

  const navigateToBill = (parsed) => {
    if (parsed) {
      navigate(`/bill/${parsed.congress}/${parsed.type}/${parsed.number}`)
    }
  }

  // The whole card can be clicked. With a keyboard or a screen reader it is the title.
  const toBill = (parsed, title) => (parsed ? <Link to={`/bill/${parsed.congress}/${parsed.type}/${parsed.number}`} onClick={(e) => e.stopPropagation()}>{title}</Link> : title)

  const formatDate = (dateString) => recordDate(dateString)

  const getVoteClass = (position) => {
    const pos = position?.toLowerCase()
    if (pos === 'yea' || pos === 'yes' || pos === 'aye') return 'dash-vote-yea'
    if (pos === 'nay' || pos === 'no') return 'dash-vote-nay'
    if (pos === 'candidate') return 'dash-vote-other dash-vote-named'
    return 'dash-vote-other'
  }

  const getBillDescription = (vote) => {
    if (vote.bill?.crs_summary) return vote.bill.crs_summary
    return null
  }

  if (loading) {
    return (
      <section className="vote-dashboard">
        <div className="dash-loading">
          <div className="dash-skeleton-card"></div>
          <div className="dash-skeleton-card"></div>
          <div className="dash-skeleton-card"></div>
        </div>
      </section>
    )
  }

  // Supabase data available
  if (dashData) {
    const { votes, complete, older, isStale, lastRun } = dashData
    const displayVotes = votes.slice(0, visibleCount)

    return (
      <section className="vote-dashboard" ref={containerRef}>
        {isStale && (
          <div className="dash-stale-banner">
            Data last updated {lastRun ? formatDate(lastRun.toISOString()) : 'unknown'}.
            Some recent votes may not be reflected yet.
          </div>
        )}

        {/* The totals are in The Record, Up Front (VotingRecordSummary.jsx). */}
        {votes.length > 0 && (
          <p className="pol-section-label">
            {complete === false ? `The newest ${votes.length} recorded votes` : votes.length === 1 ? 'The one recorded vote' : `All ${votes.length} recorded votes`}, newest first
          </p>
        )}

        {/* Vote Cards */}
        <div className="dash-vote-list">
          {displayVotes.length > 0 ? displayVotes.map((vote, index) => {
            const parsed = parseBillId(vote.bill_id)
            const description = getBillDescription(vote)
            // Procedural votes have no bill_id (or have a roll_call.question
            // that isn't a final-passage vote). For those, render question
            // text + glossary tooltips. For bill votes, render bill title.
            const isProcedural = !vote.bill_id
            const procQuestion = vote.roll_call?.question?.trim() || null
            const billTitle = vote.bill?.title
              || (vote.bill_id ? vote.bill_id.split('-').slice(1).join(' ').toUpperCase()
              : getProceduralTitle(vote))
            const isExpanded = expandedBill === index
            const explanation = billExplanations[index]

            return (
              <div key={`${vote.roll_call_id}-${index}`} className="dash-vote-card">
                <div
                  className="dash-card-content"
                  onClick={() => parsed && navigateToBill(parsed)}
                  style={{ cursor: parsed ? 'pointer' : 'default' }}
                >
                  {/* Metadata line */}
                  <div className="dash-card-meta">
                    {vote.bill_id && (
                      <span className="dash-bill-number">
                        {vote.bill_id.split('-').slice(1).join(' ').toUpperCase()}
                      </span>
                    )}
                    <span
                      className={`dash-vote-badge ${getVoteClass(vote.position)}`}
                      aria-label={votedWords(vote)}
                    >
                      {sayVote(vote)}
                    </span>
                    <VoteSource vote={vote} date={formatDate(vote.voted_at)} />
                  </div>

                  {/* Title: procedural cards render question text with
                      glossary tooltips; bill cards render plain bill title.
                      Procedural cards use a div (not h4) so the interactive
                      glossary-term spans inside don't violate ARIA semantics
                      (heading content should be static for screen readers). */}
                  {isProcedural && procQuestion ? (
                    <div className="dash-bill-title proc-question" role="heading" aria-level="4">
                      {annotateQuestion(procQuestion, activeGlossaryTerm, setActiveGlossaryTerm, tooltipRef)}
                    </div>
                  ) : (
                    <h4 className="dash-bill-title">{toBill(parsed, billTitle)}</h4>
                  )}

                  {/* One bill can come up many times: what this vote was on. */}
                  {!isProcedural && procQuestion && procQuestion !== billTitle && <p className="dash-card-question">{procQuestion}</p>}

                  {/* Description: for bill votes use bill summary; for
                      procedural votes use roll_call.description if present. */}
                  {description ? (
                    <p className="dash-bill-desc">
                      {description.length > 200 ? description.slice(0, 200) + '…' : description}
                    </p>
                  ) : isProcedural && vote.roll_call?.description ? (
                    <p className="dash-bill-desc">{vote.roll_call.description}</p>
                  ) : null}
                </div>

                {/* Official-summary explanation expand for bill votes. */}
                {vote.bill && (
                  <button
                    type="button"
                    className="dash-explain-btn btn-text"
                    onClick={(e) => {
                      e.stopPropagation()
                      handleExpandBill(parsed, billTitle, index)
                    }}
                  >
                    {isExpanded ? 'Hide explanation' : 'Explain this bill'}
                  </button>
                )}

                {isExpanded && (
                  <div className="dash-explanation">
                    {explanation ? (
                      <div className="dash-explanation-content">
                        {explanation.paragraphs?.map((p, i) => (
                          <p key={i}>{p}</p>
                        )) || <p>{explanation.explanation}</p>}
                      </div>
                    ) : (
                      <div className="dash-explanation-loading">
                        <div className="loading-spinner-small"></div>
                        <span>Loading official summary</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          }) : (
            <div className="dash-empty">
              <p>No voting records available for this representative in the current Congress.</p>
              <p className="dash-empty-sub">
                Voting records appear here after roll call votes are recorded.
              </p>
            </div>
          )}
        </div>

        {/* Load more */}
        {older === 'unread' && <p className="dash-older-unread" role="alert">The older votes could not be read just now.</p>}
        {(votes.length > visibleCount || complete === false) && (
          <button
            type="button"
            className="dash-load-more btn-outline btn-sm"
            onClick={showMore}
          >
            {older === 'reading' ? 'Loading older votes' : older === 'unread' ? 'Try again'
              : complete === false ? 'Show more votes' : `Show more votes (${votes.length - visibleCount} remaining)`}
          </button>
        )}
      </section>
    )
  }

  // Fallback: the official record
  if (official) {
    const { votes, source, isUnread, introduced } = official
    // Bills that they introduced are no votes, and say so.
    const cards = votes.length ? votes : introduced
    return (
      <section className="vote-dashboard">
        {cards.length > 0 && (
          <div className="dash-stale-banner">
            {votes.length > 0 ? `These votes come straight from ${source}, newest first. There can be more than are shown here.`
              : 'The votes could not be read just now. These are bills and amendments that this member introduced, from Congress.gov. They are not votes.'}
          </div>
        )}

        <div className="dash-vote-list">
          {cards.length > 0 ? cards.map((card, index) => {
            const parsed = parseBillNumber(card.billNumber, card.congress)
            // None for a bill that they introduced.
            const rollCallId = buildRollCallId({ ...card, roll: card.rollNumber })

            return (
              <div key={index} className="dash-vote-card">
                <div
                  className="dash-card-content"
                  onClick={() => parsed && navigateToBill(parsed)}
                  style={{ cursor: parsed ? 'pointer' : 'default' }}
                >
                  <div className="dash-card-meta">
                    {card.billNumber && (
                      <span className="dash-bill-number">{card.billNumber}</span>
                    )}
                    {votes.length > 0 ? (
                      <span
                        className={`dash-vote-badge ${getVoteClass(card.position)}`}
                        aria-label={`Voted ${sayPosition(card.position)}`}
                      >
                        {sayPosition(card.position) || 'N/A'}
                      </span>
                    ) : <span className="dash-vote-badge dash-vote-sponsor">Introduced</span>}
                    <VoteSource vote={{ roll_call_id: rollCallId, source_url: officialRollCallUrl(rollCallId) }} date={formatDate(card.date)} />
                  </div>
                  <h4 className="dash-bill-title">
                    {toBill(parsed, card.billTitle || card.description || card.question || 'Vote')}
                  </h4>
                </div>
              </div>
            )
          }) : (
            <div className="dash-empty">
              <p>{isUnread ? 'The votes could not be read just now. Load the page again in a moment.' : 'No recorded votes to show for this member right now.'}</p>
            </div>
          )}
        </div>
      </section>
    )
  }

  return null
}

export default VoteDashboard
