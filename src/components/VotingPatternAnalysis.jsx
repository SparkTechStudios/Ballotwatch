/**
 * VOTING PATTERN ANALYSIS
 * ─────────────────────────────────────────────
 *   User clicks "Analyze" → check localStorage cache
 *     hit + schemaVersion match: render instantly
 *     miss: getMemberDashboardData (Supabase) OR Congress.gov fallback
 *       → votingPatterns.js (pure compute)
 *       → votingPatternNarration.js (deterministic record-based wording)
 *       → write localStorage (vpa_ + vpa_index eviction at 25 reps)
 *       → render Signal Agreement percentage + 3 comparison bars + notable vote groups
 *   No model dependency: recorded stats and wording render together
 * ─────────────────────────────────────────────
 */

import { sayPosition } from '../../shared/voteWords.js'
import { useState, useEffect, useRef } from 'react'
import { getCurrentCongress } from '../utils/congressUtil'
import { getMemberDashboardData } from '../services/supabaseVotes'
import { getDonationsByPoliticianName, getMoneyVotesCorrelation } from '../services/donations'
import { getIndustryBreakdown } from '../data/industryMap'
import {
  VPA_SCHEMA_VERSION,
  effectivePartyCode,
  partyMajorityDirection,
  computePatternMatchScore,
  computePartyCrossover,
  computeDistrictMismatch,
  computeMoneyAligned,
  rankNotableVotes,
} from '../services/votingPatterns'
import { narrateVotes } from '../services/votingPatternNarration'
import '../styles/VotingPatternAnalysis.css'
import Term, { InfoDot } from './Term'

const MIN_VOTES = 50
const CACHE_PREFIX = 'vpa_'
const CACHE_INDEX_KEY = 'vpa_index'
const CACHE_MAX_ENTRIES = 25

/** localStorage cache helpers (with schema versioning + eviction) */
function cacheGet(bioguideId) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${bioguideId}_${getCurrentCongress()}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.schemaVersion !== VPA_SCHEMA_VERSION) return null
    return parsed
  } catch {
    return null
  }
}

function cacheSet(bioguideId, payload) {
  try {
    const key = `${CACHE_PREFIX}${bioguideId}_${getCurrentCongress()}`
    const entry = { ...payload, schemaVersion: VPA_SCHEMA_VERSION, cachedAt: Date.now() }
    localStorage.setItem(key, JSON.stringify(entry))
    // Update index + evict oldest.
    let index = []
    try {
      index = JSON.parse(localStorage.getItem(CACHE_INDEX_KEY) || '[]')
    } catch { /* ignore */ }
    index = index.filter(k => k !== key)
    index.push(key)
    while (index.length > CACHE_MAX_ENTRIES) {
      const oldest = index.shift()
      localStorage.removeItem(oldest)
    }
    localStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(index))
  } catch {
    /* localStorage may be full or disabled; fail silently */
  }
}

/** Attach a stable annotation to each ranked vote for narration input. */
function annotateRanked(votes, bioguideId, partyCode) {
  const effParty = effectivePartyCode(bioguideId, partyCode)
  return votes.map(v => {
    const actual = v.position === 'Yea' || v.position === 'Yes' ? 1 : v.position === 'Nay' || v.position === 'No' ? 0 : null
    const pDir = partyMajorityDirection(v.roll_call_stats, effParty)
    const matched = actual !== null && pDir !== null ? (actual === pDir ? 1 : 0) : null
    const yea = ((v.roll_call_stats?.dem_yea ?? 0) + (v.roll_call_stats?.rep_yea ?? 0) + (v.roll_call_stats?.ind_yea ?? 0))
    const nay = ((v.roll_call_stats?.dem_nay ?? 0) + (v.roll_call_stats?.rep_nay ?? 0) + (v.roll_call_stats?.ind_nay ?? 0))
    const margin = yea + nay > 0 ? Math.abs(yea - nay) : null
    return { vote: v, actual, pDir, matched, margin }
  })
}

export default function VotingPatternAnalysis({ member }) {
  const bioguideId = member?.bioguideId || member?.id
  const partyCode = member?.partyHistory?.[0]?.partyName || member?.party || ''
  const state = member?.state || member?.terms?.[0]?.state
  const district = member?.terms?.[0]?.district
  const displayName = member?.directOrderName || member?.invertedOrderName || `${member?.firstName ?? ''} ${member?.lastName ?? ''}`.trim()

  const [analysis, setAnalysis] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [methodologyOpen, setMethodologyOpen] = useState(false)
  const inFlight = useRef(false)

  // Auto-render from cache on mount, but don't auto-trigger analysis.
  useEffect(() => {
    if (!bioguideId) return
    const cached = cacheGet(bioguideId)
    if (cached) setAnalysis(cached)
  }, [bioguideId])

  const runAnalysis = async () => {
    if (inFlight.current || !bioguideId) return
    inFlight.current = true
    setLoading(true)
    setError(null)

    try {
      const dash = await getMemberDashboardData(bioguideId)
      if (!dash?.votes?.length) {
        setError('Voting history not available yet. Try again later.')
        return
      }
      if (dash.votes.length < MIN_VOTES) {
        setAnalysis({
          belowThreshold: true,
          totalVotes: dash.votes.length,
        })
        return
      }

      // Donor data for money-aligned + classifier donor signal.
      let topDonorIndustries = []
      let correlations = []
      try {
        const donationsData = await getDonationsByPoliticianName(displayName, state)
        if (donationsData?.donors?.length) {
          topDonorIndustries = getIndustryBreakdown(donationsData.donors)
          const bills = dash.votes.map(v => v.bill).filter(Boolean)
          correlations = await getMoneyVotesCorrelation(topDonorIndustries, dash.votes, bills)
        }
      } catch (err) {
        console.warn('[VPA] Donor data unavailable:', err.message)
      }

      const common = { bioguideId, partyCode, votes: dash.votes }
      const score = computePatternMatchScore({ ...common, state, district, topDonorIndustries, correlations })
      const crossover = computePartyCrossover(common)
      const mismatch = computeDistrictMismatch({ ...common, state, district })
      const money = computeMoneyAligned({ topDonorIndustries, correlations })
      const { typical, atypical } = rankNotableVotes(common)

      const annotatedTypical = annotateRanked(typical, bioguideId, partyCode)
      const annotatedAtypical = annotateRanked(atypical, bioguideId, partyCode)

      const { narrations: typicalN, degraded: degA } = await narrateVotes(annotatedTypical)
      const { narrations: atypicalN, degraded: degB } = await narrateVotes(annotatedAtypical)

      const result = {
        belowThreshold: false,
        score,
        crossover,
        mismatch,
        money,
        typical: annotatedTypical.map((a, i) => ({ ...a, narration: typicalN[i] })),
        atypical: annotatedAtypical.map((a, i) => ({ ...a, narration: atypicalN[i] })),
        degraded: degA || degB,
        generatedAt: Date.now(),
      }
      setAnalysis(result)
      cacheSet(bioguideId, result)
    } catch (err) {
      console.error('[VPA] Analysis failed:', err)
      setError('Could not complete analysis. Try again in a moment.')
    } finally {
      setLoading(false)
      inFlight.current = false
    }
  }

  if (!bioguideId) return null

  return (
    <section className="vpa-section" aria-labelledby="vpa-heading">
      <div className="vpa-heading-row">
        <h2 id="vpa-heading" className="vpa-heading">
          Voting Pattern Analysis
        </h2>
      </div>

      {!analysis && !loading && !error && (
        <div className="vpa-default">
          <p className="vpa-teaser">
            See how often this member voted the same way as most of their own <span style={{ whiteSpace: 'nowrap' }}><Term id="party">party</Term>,</span>{' '}
            how their votes compare with how their <Term id="district">district</Term> voted for president,
            and how they line up with the industries that gave to their campaign. Notable votes are explained from the recorded data.
          </p>
          <button
            type="button"
            className="vpa-analyze-btn btn-primary"
            onClick={runAnalysis}
            disabled={loading}
            aria-expanded={!!analysis}
          >
            Analyze voting patterns
          </button>
        </div>
      )}

      {loading && (
        <div className="vpa-loading">
          <div className="loading-spinner" aria-hidden="true"></div>
          <p>Analyzing voting patterns</p>
        </div>
      )}

      {error && (
        <div className="vpa-error">
          <p>{error}</p>
          <button type="button" className="vpa-analyze-btn btn-outline" onClick={runAnalysis}>Retry</button>
        </div>
      )}

      {analysis?.belowThreshold && (
        <div className="vpa-empty">
          <p>
            Analysis available after {displayName || 'this member'} has cast at least
            {' '}{MIN_VOTES} roll-call votes this Congress. Currently: {analysis.totalVotes}.
          </p>
        </div>
      )}

      {analysis && !analysis.belowThreshold && (
        <div className="vpa-content">
          <ScoreBlock analysis={analysis} />
          <Flags analysis={analysis} />
          <NotableVotes analysis={analysis} />
          <div className="vpa-footer">
            <button type="button" className="vpa-methodology-link btn-text" onClick={() => setMethodologyOpen(true)}>
              Methodology and data sources
            </button>
            <button type="button" className="vpa-refresh-link btn-text" onClick={runAnalysis} aria-label="Re-run analysis">
              Refresh analysis
            </button>
          </div>
        </div>
      )}

      {methodologyOpen && <MethodologyModal onClose={() => setMethodologyOpen(false)} />}
    </section>
  )
}

function ScoreBlock({ analysis }) {
  const s = analysis.score
  if (!s || s.score === null) {
    return (
      <div className="vpa-score-block">
        <p className="vpa-score-caption">
          Signal agreement unavailable: insufficient comparison coverage across votes.
        </p>
      </div>
    )
  }
  return (
    <div className="vpa-score-block">
      <div className="vpa-score-number-row">
        <span className="vpa-score-number" aria-hidden="true">{s.score}%</span>
        <span className="vpa-score-label"><Term def="The share of yes-or-no votes where this member voted the way the comparisons predicted: mostly with their party, plus their district's lean and their donors' industries. Higher means more predictable, not better." label="Signal Agreement">Signal Agreement</Term></span>
      </div>
      <p className="vpa-score-caption">
        Share of substantive votes that matched the available comparison signals.
        Based on {s.signalCoverage?.usable ?? 0} substantive votes.
      </p>
      <span className="visually-hidden">
        Signal Agreement: {s.score} out of 100, based on {s.signalCoverage?.usable ?? 0} substantive votes.
      </span>
    </div>
  )
}

function FlagBar({ label, def, rate, description, ariaLabel }) {
  const pct = typeof rate === 'number' ? Math.max(0, Math.min(100, rate)) : null
  return (
    <div className="vpa-flag">
      <div className="vpa-flag-row">
        <span className="vpa-flag-label">{label}{def && <InfoDot def={def} label={label} />}</span>
        <span
          className="vpa-flag-track"
          role="progressbar"
          aria-valuenow={pct ?? 0}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={ariaLabel}
        >
          {pct !== null && <span className="vpa-flag-fill" style={{ width: `${pct}%` }} />}
        </span>
        <span className="vpa-flag-pct">{pct !== null ? `${pct}%` : 'No data'}</span>
      </div>
      <p className="vpa-flag-desc">{description}</p>
    </div>
  )
}

function Flags({ analysis }) {
  const { crossover, mismatch, money } = analysis

  const moneyDesc = money?.available
    ? `Of ${money.industryVotes} industry-tagged votes, ${money.alignedCount} matched the recorded vote pattern for top donor industries.`
    : money?.industryVotes > 0
      ? `Insufficient industry-tagged votes for money alignment.`
      : `No donor-industry data available for this member.`

  const crossoverDesc = crossover?.substantiveCount
    ? `Voted differently from the party majority on ${crossover.crossoverCount} of ${crossover.substantiveCount} substantive votes${
        crossover.topPolicyAreas.length > 0
          ? `. Most crossovers: ${crossover.topPolicyAreas.map(p => `${p.area} (${p.crossPct}%)`).join(', ')}.`
          : '.'
      }`
    : 'Not enough comparable votes to compute crossover rate.'

  const mismatchDesc = mismatch?.available
    ? `${mismatch.mismatchCount} votes differed from the district's 2024 presidential lean out of ${mismatch.substantiveCount} substantive votes.`
    : `District lean not available. It is shown as a rate when this member's district is included in the data set.`

  return (
    <div className="vpa-flags">
      <FlagBar
        label="Donor-industry overlap"
        def="Of the votes on topics tied to the industries that gave the most to this member's campaign, how many went the way those industries' pattern suggests. Overlap is not proof the money changed a vote."
        rate={money?.available ? money.alignmentRate : null}
        description={moneyDesc}
        ariaLabel={`Donor-industry overlap: ${money?.alignmentRate ?? 'unavailable'}%`}
      />
      <FlagBar
        label="Different from party majority"
        def="How often this member voted the opposite way from most of their own party."
        rate={crossover?.substantiveCount ? crossover.crossoverRate : null}
        description={crossoverDesc}
        ariaLabel={`Different from party majority: ${crossover?.crossoverRate ?? 'unavailable'}%`}
      />
      <FlagBar
        label="District-lean difference"
        def="How often this member's vote went against the way their district leaned in the 2024 presidential election."
        rate={mismatch?.available ? mismatch.mismatchRate : null}
        description={mismatchDesc}
        ariaLabel={`District-lean difference: ${mismatch?.mismatchRate ?? 'unavailable'}%`}
      />
    </div>
  )
}

function NotableVotes({ analysis }) {
  const { typical, atypical } = analysis
  return (
    <div className="vpa-notable">
      <h3 className="vpa-notable-heading">Notable Votes</h3>
      <p className="vpa-notable-subtitle">
        Ranked by vote margin. {typical?.length ?? 0} matched the party majority and {atypical?.length ?? 0} differed from it.
      </p>
      <div className="vpa-notable-grid">
        <NotableColumn title="Matched Party Majority" items={typical ?? []} empty="No party-majority matches with substantive roll-call data." />
        <NotableColumn title="Different From Party Majority" items={atypical ?? []} empty="No substantive votes differed from the party majority in this data set." />
      </div>
    </div>
  )
}

function NotableColumn({ title, items, empty }) {
  return (
    <div className="vpa-notable-col">
      <h4 className="vpa-notable-coltitle">{title}</h4>
      {items.length === 0 ? (
        <p className="vpa-notable-empty">{empty}</p>
      ) : (
        <ul className="vpa-notable-list">
          {items.map((item, i) => (
            <li className="vpa-notable-item" key={item.vote.roll_call_id || i}>
              <div className="vpa-notable-meta">
                <span className="vpa-notable-bill">{item.vote.bill?.title ?? 'Unlabeled measure'}</span>
                <span className="vpa-notable-stats">
                  {sayPosition(item.vote.position) || 'No position'}
                  {item.margin != null && ` · margin ${item.margin}`}
                </span>
              </div>
              <aside className="vpa-notable-narration" aria-label="AI narration">
                {item.narration}
              </aside>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function MethodologyModal({ onClose }) {
  return (
    <div className="vpa-modal-backdrop" onClick={onClose} role="presentation">
      <div className="vpa-modal" role="dialog" aria-modal="true" aria-labelledby="vpa-method-title" onClick={e => e.stopPropagation()}>
        <h2 id="vpa-method-title" className="vpa-modal-title">Methodology</h2>
        <div className="vpa-modal-body">
          <p>
            <strong>Signal Agreement</strong> is the percentage of substantive votes (Yea / Nay)
            where the member's position matched a deterministic comparison. The comparison
            combines up to three descriptive signals:
          </p>
          <ul>
            <li><strong>Party majority direction</strong>: how most of the member's effective party voted on that roll call (weight 60%).</li>
            <li><strong>Donor-industry direction</strong>: when the bill's policy area matches the member's top 5 donor industries, uses the member's historical voting pattern on that industry (weight 25%).</li>
            <li><strong>District lean</strong>: compares the vote with the district's 2024 presidential lean relative to the member's party (weight 15%).</li>
          </ul>
          <p>
            Missing signals are handled by renormalizing the remaining weights.
            The comparison baseline is Yea when the weighted sum is at least 0.5.
          </p>
          <p>
            <strong>Notable votes</strong> are ranked by vote margin (closest first), then by
            most recent. One column lists close substantive votes matching the member's
            party majority. The other lists close substantive votes that differed from it.
            Ranking is deterministic and does not use the LLM.
          </p>
          <p>
            <strong>Data sources:</strong> Congress.gov (roll-call votes, bills, policy areas),
            FEC via the Campaign Finance section (donor industries), and 2024 presidential
            margins by district/state (Daily Kos Elections, CC BY-SA 4.0; partial coverage
            while full dataset is being imported).
          </p>
          <p>
            <strong>About the wording:</strong> Each one-sentence description is built
            directly from the recorded position and party-majority comparison. No model
            generates or interprets these sentences.
          </p>
        </div>
        <button type="button" className="vpa-modal-close btn-outline" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}
