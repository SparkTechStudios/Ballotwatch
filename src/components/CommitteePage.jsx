import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import SEO from './SEO'
import MethodologyModal from './MethodologyModal'
import { InfoDot } from './Term'
import { COMMITTEE_GLOSSARY } from '../../etl/data/committees'
import {
  getBillsForCommittee,
  getAllBillsForCommittee,
  getCommitteeSurvival,
} from '../services/billsDb'
import { getBillDisplayTitle, formatBillId } from '../utils/billTitle'
import { getCurrentCongress } from '../utils/congressUtil'
import { ordinalCongress } from '../../shared/memberRecord.js'
import '../styles/CommitteePage.css'

/**
 * /committee/:code: committee detail page.
 *
 * IA per design-review D1:
 *   1. Masthead: kicker, title, deck (gloss), stats line
 *   2. Section 1: Bills currently in committee (PRIMARY): last 90 days
 *      Fallback: "Show all-time"
 *   3. Section 2: Members (PoliticianCard reuse)
 *   4. Section 3: Historical activity (Geist Mono stats per Congress)
 *
 * In-app navigation only: no SEO claim (per outside-voice D20).
 *
 * Behind VITE_BILLS_SHOW_ROUTING_PANEL: the route registration check
 * happens in App.jsx so unflagged users never see a broken link.
 */

function bumpMetric(name) {
  try {
    fetch('/api/metrics/inc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metric_name: name }),
      keepalive: true,
    }).catch(() => {})
  } catch (_) {
    /* no-op */
  }
}

function partyClass(party) {
  if (!party) return ''
  const p = String(party).toLowerCase()
  if (p.startsWith('d')) return 'party-tag-dem'
  if (p.startsWith('r')) return 'party-tag-rep'
  return 'party-tag-ind'
}

function partyAbbrev(party) {
  if (!party) return ''
  const p = String(party).toLowerCase()
  if (p.startsWith('d')) return 'D'
  if (p.startsWith('r')) return 'R'
  return 'I'
}

// The current Congress and the two before it.
const shownCongresses = (current = getCurrentCongress()) => [current - 2, current - 1, current]

export default function CommitteePage() {
  const { code: rawCode } = useParams()
  const code = (rawCode || '').toUpperCase()
  const gloss = COMMITTEE_GLOSSARY[code]

  const [bills, setBills] = useState([])
  const [showAllTime, setShowAllTime] = useState(false)
  const [billsLoading, setBillsLoading] = useState(true)
  const [billsError, setBillsError] = useState(null)

  const [survival, setSurvival] = useState({})  // one row per Congress shown
  const [methodologyAnchor, setMethodologyAnchor] = useState(null)

  useEffect(() => {
    bumpMetric('committee_page_visited')
    let cancelled = false

    async function loadBills() {
      setBillsLoading(true)
      setBillsError(null)
      try {
        const recent = await getBillsForCommittee(code, { sinceDays: 90, limit: 50 })
        if (cancelled) return
        if (recent.length === 0 && showAllTime) {
          const all = await getAllBillsForCommittee(code, { limit: 100 })
          if (cancelled) return
          setBills(all)
        } else {
          setBills(recent)
        }
      } catch (err) {
        if (cancelled) return
        console.error('[CommitteePage] bills load failed:', err)
        setBillsError('Failed to load bills, try refresh.')
      } finally {
        if (!cancelled) setBillsLoading(false)
      }
    }

    async function loadSurvival() {
      try {
        const congresses = shownCongresses()
        const results = await Promise.all(
          congresses.map((c) => getCommitteeSurvival(code, c))
        )
        if (cancelled) return
        const next = {}
        congresses.forEach((c, i) => {
          next[c] = results[i]
        })
        setSurvival(next)
      } catch (_) {
        /* survival is best-effort */
      }
    }

    loadBills()
    loadSurvival()

    return () => {
      cancelled = true
    }
  }, [code, showAllTime])

  const handleShowAllTime = async () => {
    setShowAllTime(true)
    setBillsLoading(true)
    try {
      const all = await getAllBillsForCommittee(code, { limit: 100 })
      setBills(all)
    } catch (err) {
      setBillsError('Failed to load all-time bills.')
    } finally {
      setBillsLoading(false)
    }
  }

  const committeeName = gloss?.name || code
  const chamber = gloss?.chamber || 'unknown'
  const deck = gloss?.gloss || 'Jurisdiction details not yet documented.'
  const congress = getCurrentCongress()

  const currentSurvival = survival[congress]
  const billsReferred = currentSurvival?.bills_referred_as_primary
  const advancePct = currentSurvival?.survival_pct

  return (
    <div className="committee-page">
      <SEO
        title={committeeName}
        description={deck}
        path={`/committee/${code}`}
      />

      <header className="committee-masthead">
        <h1 className="committee-title">{committeeName}<InfoDot id="committee" /></h1>
        <p className="committee-deck">{deck}</p>
        <p className="committee-meta">
          {chamber === 'house' ? 'House committee' : chamber === 'senate' ? 'Senate committee' : 'Congressional committee'}
          {' · '}{ordinalCongress(congress)} Congress
        </p>
        <div className="committee-stats">
          {/* No row means not counted yet, which is not the same as none. */}
          {billsReferred != null && <span>{billsReferred} bills sent here<InfoDot id="referred" /></span>}
          {advancePct != null && (
            <>
              <span className="committee-stats-sep">·</span>
              <span>{advancePct}% advance rate<InfoDot def="The share of bills sent to this committee that it approved and sent on to the full House or Senate." label="Advance rate" glossaryLink={false} /> ({ordinalCongress(congress)} Congress, primary referrals only)</span>
            </>
          )}
          {advancePct == null && (
            <>
              {billsReferred != null && <span className="committee-stats-sep">·</span>}
              <span className="committee-stats-insufficient">
                Not enough history yet to show how many bills it moves forward
              </span>
            </>
          )}
        </div>
      </header>

      {/* SECTION 1: Bills currently in committee */}
      <section className="committee-section">
        <h2 className="committee-section-title">Bills Currently In Committee</h2>
        <p className="committee-section-subtitle">
          {showAllTime
            ? 'All-time bills referred to this committee'
            : `${bills.length} referred in the last 90 days`}
        </p>

        {billsLoading && (
          <div className="committee-loading">
            <div className="loading-spinner-small"></div> Loading bills…
          </div>
        )}
        {!billsLoading && billsError && (
          <p className="committee-error">{billsError}</p>
        )}
        {!billsLoading && !billsError && bills.length === 0 && !showAllTime && (
          <p className="committee-empty">
            No bills referred in last 90 days.{' '}
            <button className="committee-link-button btn-text" onClick={handleShowAllTime}>
              Show all-time
            </button>
          </p>
        )}
        {!billsLoading && !billsError && bills.length === 0 && showAllTime && (
          <p className="committee-empty">No bills referred to this committee yet.</p>
        )}
        {!billsLoading && !billsError && bills.length > 0 && (
          <ul className="committee-bills-list">
            {bills.map((bill) => (
              <li key={bill.id} className="committee-bill-row">
                <Link to={`/bill/${bill.congress}/${bill.type?.toLowerCase()}/${bill.number}`} className="committee-bill-link">
                  <span className="committee-bill-id">{formatBillId(bill)}</span>
                  <span className="committee-bill-title">{getBillDisplayTitle(bill)}</span>
                  {bill.sponsors?.[0] && (
                    <span className="committee-bill-sponsor">
                      {bill.sponsors[0].fullName}
                      {bill.sponsors[0].party && (
                        <span className={`committee-bill-party ${partyClass(bill.sponsors[0].party)}`}>
                          {' '}{partyAbbrev(bill.sponsors[0].party)}
                        </span>
                      )}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* SECTION 3: Historical activity (Section 2: members: deferred:
          requires a separate committee_members table we haven't built yet) */}
      <section className="committee-section">
        <h2 className="committee-section-title">Historical Activity</h2>
        <p className="committee-section-subtitle">Last 3 Congresses</p>
        <dl className="committee-historical">
          {shownCongresses(congress).map((c) => {
            const row = survival[c]
            const label = ordinalCongress(c)
            if (!row) {
              return (
                <div key={c} className="committee-historical-row">
                  <dt>{label}:</dt>
                  <dd>Not yet backfilled</dd>
                </div>
              )
            }
            if (row.survival_pct == null) {
              return (
                <div key={c} className="committee-historical-row">
                  <dt>{label}:</dt>
                  <dd>{row.bills_referred_as_primary} bills referred · insufficient history for rate</dd>
                </div>
              )
            }
            return (
              <div key={c} className="committee-historical-row">
                <dt>{label}:</dt>
                <dd>
                  {row.bills_referred_as_primary} bills referred · {row.survival_pct}% advanced
                </dd>
              </div>
            )
          })}
        </dl>
        <a
          href="#methodology"
          className="committee-methodology-link btn-text"
          aria-label="How we compute committee advance rate (opens modal)"
          onClick={(e) => {
            e.preventDefault()
            setMethodologyAnchor('committee-survival')
          }}
        >
          How we compute advance rate
        </a>
      </section>

      <MethodologyModal
        open={!!methodologyAnchor}
        anchor={methodologyAnchor}
        onClose={() => setMethodologyAnchor(null)}
      />
    </div>
  )
}
