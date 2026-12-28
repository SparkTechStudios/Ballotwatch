/**
 * VOTING PATTERN ANALYSIS
 * ─────────────────────────────────────────────
 *   User clicks "Analyze" → check localStorage cache
 *     hit + schemaVersion match: render instantly
 *     miss: getMemberDashboardData (Supabase) OR Congress.gov fallback
 *       → votingPatterns.js (pure compute)
 *       → votingPatternNarration.js (deterministic record-based wording)
 *       → write localStorage (vpa_ + vpa_index eviction at 25 reps)
 *       → render how much went as expected + 3 comparison bars + the closest votes
 *   No model dependency: recorded stats and wording render together
 * ─────────────────────────────────────────────
 */

import { votesComparedWith } from '../../shared/caucus.js'
import { useState, useEffect, useRef } from 'react'
import { getCurrentCongress } from '../utils/congressUtil'
import { getMemberDashboardData } from '../services/supabaseVotes'
import { getDonationsByPoliticianName, getMoneyVotesCorrelation, yearLeft } from '../services/donations'
import { getIndustryBreakdown } from '../data/industryMap'
import {
  VPA_SCHEMA_VERSION,
  effectivePartyCode,
  partyMajorityDirection,
  computePatternMatchScore,
  computePartyCrossover,
  computeDistrictMismatch,
  computeMoneyAligned,
  donorIndustries,
  isOfDistrict,
  rankNotableVotes,
} from '../services/votingPatterns'
import { narrateVotes } from '../services/votingPatternNarration'
import { recordDate } from '../utils/recordDate.js'
import { sharePhrase } from '../../shared/percent.js'
import '../styles/VotingPatternAnalysis.css'
import Term, { InfoDot } from './Term'

const MIN_VOTES = 50
const CACHE_PREFIX = 'vpa_'
const CACHE_INDEX_KEY = 'vpa_index'
const CACHE_MAX_ENTRIES = 25
// New votes come in every night, and a member can change party or seat.
const CACHE_FOR = 24 * 60 * 60 * 1000

/** localStorage cache helpers (with schema versioning + eviction) */
function cacheGet(bioguideId, seat) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${bioguideId}_${getCurrentCongress()}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed?.schemaVersion !== VPA_SCHEMA_VERSION || parsed.seat !== seat || !(Date.now() - parsed.cachedAt < CACHE_FOR)) return null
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
    const tally = yea + nay > 0 ? { yes: yea, no: nay } : null
    return { vote: v, actual, pDir, matched, tally, others: votesComparedWith(bioguideId, partyCode) }
  })
}

const campaignOf = (donations) => donations?.candidate ? `${donations.candidate.id} ${donations.cycle}` : null

/**
 * `donations`: what the page shows about their campaign, once it has that, and `donationsAnswer` the request for it. The analysis
 * goes by the same campaign.
 */
export default function VotingPatternAnalysis({ member, donations = null, donationsAnswer = null }) {
  const bioguideId = member?.bioguideId || member?.id
  const partyCode = member?.partyHistory?.[0]?.partyName || member?.party || ''
  const state = member?.state || member?.terms?.[0]?.state
  // The seat they hold now, as the page says it. An earlier term can have been in another district.
  const { district, chamber } = member ?? {}
  const others = votesComparedWith(bioguideId, partyCode)
  const seat = [others, state, chamber, district].join(' ')
  const displayName = member?.directOrderName || member?.invertedOrderName || `${member?.firstName ?? ''} ${member?.lastName ?? ''}`.trim()

  const [found, setAnalysis] = useState(null)
  const analysis = found?.campaign && donations && found.campaign !== campaignOf(donations) ? null : found
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [methodologyOpen, setMethodologyOpen] = useState(false)
  const inFlight = useRef(false)

  // Auto-render from cache on mount, but don't auto-trigger analysis.
  useEffect(() => {
    if (!bioguideId) return
    setAnalysis(cacheGet(bioguideId, seat))
  }, [bioguideId, seat])

  const runAnalysis = async () => {
    if (inFlight.current || !bioguideId) return
    inFlight.current = true
    setLoading(true)
    setError(null)
    // The request of now. By the time that the votes are there, the page can be another member's.
    const answer = donationsAnswer?.current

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
      // On a few of the newest votes it can be missing for a day. Without most of them there is nothing to say.
      const canCompare = dash.votes.filter((v) => /^(yea|yes|nay|no)$/i.test(v.position || '')).length
      if (others && dash.splitsMissing > canCompare / 10) {
        setError(`How other ${others} voted could not be read just now. Try again in a moment.`)
        return
      }

      // Donor data for money-aligned + classifier donor signal.
      let topDonorIndustries = []
      let correlations = []
      let donorsRead = false
      let campaign = null
      let isUnsure = false
      let cycle = null
      try {
        // When the page is without the donors, they are asked for once more.
        const onPage = await answer
        const donationsData = onPage && !onPage.dataUnavailable ? onPage : await getDonationsByPoliticianName(displayName, state, { left: yearLeft(member) })
        campaign = campaignOf(donationsData)
        donorsRead = Boolean(donationsData && !donationsData.dataUnavailable) && (!onPage || campaign === campaignOf(onPage))
        isUnsure = Boolean(donationsData?.isUnsure)
        cycle = (donorsRead ? donationsData : onPage ?? donationsData)?.cycle || null
        if (donorsRead && donationsData.donors?.length) {
          topDonorIndustries = getIndustryBreakdown(donationsData.donors)
          const bills = dash.votes.map(v => v.bill).filter(Boolean)
          correlations = await getMoneyVotesCorrelation(topDonorIndustries, dash.votes, bills)
        }
      } catch (err) {
        console.warn('[VPA] Donor data unavailable:', err.message)
      }

      const common = { bioguideId, partyCode, votes: dash.votes }
      const score = computePatternMatchScore({ ...common, state, district, chamber, topDonorIndustries, correlations })
      const crossover = computePartyCrossover(common)
      const mismatch = computeDistrictMismatch({ ...common, state, district, chamber })
      const money = {
        cycle,
        ...computeMoneyAligned({ topDonorIndustries, correlations }),
        donorsRead,
        industriesKnown: donorIndustries(topDonorIndustries).length > 0,
      }
      const { typical, atypical } = rankNotableVotes(common)

      const annotatedTypical = annotateRanked(typical, bioguideId, partyCode)
      const annotatedAtypical = annotateRanked(atypical, bioguideId, partyCode)

      const { narrations: typicalN, degraded: degA } = await narrateVotes(annotatedTypical)
      const { narrations: atypicalN, degraded: degB } = await narrateVotes(annotatedAtypical)

      const result = {
        belowThreshold: false,
        seat,
        campaign: donorsRead ? campaign : null,
        others,
        place: isOfDistrict({ state, district, chamber }) ? 'district' : 'state',
        score,
        crossover,
        mismatch,
        money,
        typical: annotatedTypical.map((a, i) => ({ ...a, narration: typicalN[i] })),
        atypical: annotatedAtypical.map((a, i) => ({ ...a, narration: atypicalN[i] })),
        degraded: degA || degB,
        generatedAt: Date.now(),
        covers: { votes: dash.votes.length, since: dash.votes.at(-1)?.voted_at || null, until: dash.votes[0]?.voted_at || null, newestOnly: dash.complete === false },
      }
      setAnalysis(result)
      // Without the donors it is only half of it, and they can come the next time. So can the race that could not be read.
      if (donorsRead && !isUnsure) cacheSet(bioguideId, result)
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
            {others ? (
              <>
                See how often this member voted the same way as most <Term id="party">{others}</Term>, how their votes compare with how
                their <Term id="district">district</Term> or state voted for president, and how they vote on the
                industries that gave to their campaign. The closest votes are listed too.
              </>
            ) : (
              <>
                See how this member votes on the industries that gave to their campaign. An independent, and no <Term id="party">party</Term> caucus
                is on record, so there is no party to compare with.
              </>
            )}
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

      {analysis?.belowThreshold && !error && (
        <div className="vpa-empty">
          <p>
            The analysis needs at least {MIN_VOTES} recorded votes. {displayName || 'This member'} has {analysis.totalVotes} so far, missed ones included.
          </p>
        </div>
      )}

      {analysis && !analysis.belowThreshold && !error && (
        <div className="vpa-content">
          {analysis.covers && (
            <p className="vpa-covers">
              {analysis.covers.newestOnly ? `The newest ${analysis.covers.votes}` : `All ${analysis.covers.votes}`} recorded votes as of {recordDate(analysis.generatedAt)}{period(analysis.covers)}. Only a yes or a no can be compared.
            </p>
          )}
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

const period = ({ since, until }) => {
  const [from, to] = [since, until].map((day) => day && recordDate(day))
  return !from || !to ? '' : from === to ? `, all of ${to}` : `, from ${from} to ${to}`
}

const listed = (parts) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`)

function ScoreBlock({ analysis }) {
  const { score: s, others, place } = analysis
  if (!s || s.score === null) {
    return (
      <div className="vpa-score-block">
        <p className="vpa-score-caption">There is too little to compare these votes with.</p>
      </div>
    )
  }
  const { usable } = s.signalCoverage
  const { party, donor, neither } = s.decided
  const byDonors = 'how this member usually votes on the topics of their largest named donors’ industries, worked out from these same votes'
  return (
    <div className="vpa-score-block">
      <p className="vpa-score-label"><strong className="vpa-score-number">{sharePhrase(s.matched, usable)}</strong> of {usable} yes or no votes went as expected</p>
      <p className="vpa-score-caption">
        {party > 0
          ? `What to expect is how most ${others} voted${donor > 0 ? `, and for ${donor} of these votes, on which that is no help, ${byDonors}` : ''}.`
          : `What to expect is ${byDonors}.`}
        {neither > 0 && ` ${neither} more ${neither === 1 ? 'is' : 'are'} left out, because there is nothing to go by.`}
        {' '}This looks back and is our own estimate. It is no forecast and no grade.
      </p>
    </div>
  )
}

// `share`: how many, of how many. Null when there is nothing to compare.
function FlagBar({ label, def, share, description }) {
  return (
    <div className="vpa-flag">
      <div className="vpa-flag-row">
        <span className="vpa-flag-label">{label}{def && <InfoDot def={def} label={label} />}</span>
        <span className="vpa-flag-track" aria-hidden="true">
          {share && <span className="vpa-flag-fill" style={{ width: `${(share[0] / share[1]) * 100}%` }} />}
        </span>
        <span className="vpa-flag-pct">{share ? sharePhrase(...share) : 'No data'}</span>
      </div>
      <p className="vpa-flag-desc">{description}</p>
    </div>
  )
}

function Flags({ analysis }) {
  const { crossover, mismatch, money, others, place } = analysis
  const nobody = 'An independent, and no party caucus is on record, so there is no party to compare with.'

  const gaveMost = `topics of the industries of their largest named donors${money?.cycle ? ` in the ${money.cycle} election cycle` : ''}`
  const moneyDesc = !money?.donorsRead
    ? 'We could not read who gave to this member’s campaign.'
    : money.available
    ? `${money.alignedCount} of ${money.industryVotes} votes about ${gaveMost} went the way this member usually votes on that topic.${money.aboutThem > money.industryVotes ? ` ${money.aboutThem - money.industryVotes} more are left out: too few on their topic, or as many yes as no.` : ''}`
    : money?.aboutThem > 0
      ? `${money.aboutThem} yes or no ${money.aboutThem === 1 ? 'vote was' : 'votes were'} about ${gaveMost}: too few, or on a topic as many yes as no, so there is nothing to say.`
      : money.industriesKnown
        ? `None of these votes was a yes or a no about ${gaveMost}.`
        : 'We know the industry of none of their donors.'

  const without = crossover?.leftOut > 0 ? ` ${crossover.leftOut} more ${crossover.leftOut === 1 ? 'is' : 'are'} left out here: most ${others} did not vote one way, or how they voted is not known yet.` : ''
  const crossoverDesc = !others ? nobody : crossover?.substantiveCount
    ? `${crossover.crossoverCount} of ${crossover.substantiveCount} yes or no votes.${
        crossover.topPolicyAreas.length > 0
          ? ` Most often about ${listed(crossover.topPolicyAreas.map(p => `${p.area} (${p.crossCount} of ${p.total})`))}.`
          : ''
      }${without}`
    : 'There are too few votes to compare.'

  const compared = mismatch?.available && mismatch.substantiveCount > 0
  const mismatchDesc = compared
    ? `${mismatch.mismatchCount} of ${mismatch.substantiveCount} yes or no votes went against the way their ${place} voted for president in 2024${crossover?.leftOut > 0 ? ', with the same ones left out' : ''}.`
    : !others ? nobody
      : mismatch?.available ? 'There are too few votes to compare.'
        : `We do not have the 2024 vote for president of this ${place}.`

  return (
    <div className="vpa-flags">
      <FlagBar
        label={`Against most ${others || 'of their party'}`}
        def="How often this member voted the opposite way from most of their own party, or of the one they caucus with."
        share={others && crossover?.substantiveCount ? [crossover.crossoverCount, crossover.substantiveCount] : null}
        description={crossoverDesc}
      />
      <FlagBar
        label={`Against how their ${place} leans`}
        def={`A ${place} that voted for this member's party for president counts as expecting a vote with that party, and any other ${place} as expecting a vote against it.`}
        share={compared ? [mismatch.mismatchCount, mismatch.substantiveCount] : null}
        description={mismatchDesc}
      />
      <FlagBar
        label="Same way on donors’ industries"
        def="On the topics of the industries that gave the most to this member's campaign: how often they voted the way they usually vote on that topic, which is the way of most of these same votes. It does not show that money changed a vote."
        share={money?.available ? [money.alignedCount, money.industryVotes] : null}
        description={moneyDesc}
      />
    </div>
  )
}

function NotableVotes({ analysis }) {
  const { typical, atypical, others, crossover } = analysis
  if (!others) return null
  const none = crossover?.leftOut > 0 ? 'None of the votes that can be compared' : 'No yes or no vote'
  return (
    <div className="vpa-notable">
      <h3 className="vpa-notable-heading">The Closest Votes</h3>
      <p className="vpa-notable-subtitle">The closest count first, then the newest vote.</p>
      <div className="vpa-notable-grid">
        <NotableColumn title={`With Most ${others}`} items={typical ?? []} empty={`${none} went with most ${others}.`} />
        <NotableColumn title={`Against Most ${others}`} items={atypical ?? []} empty={`${none} went against most ${others}.`} />
      </div>
    </div>
  )
}

// Two votes on one day about the same bill can have the same question. The number tells them apart.
const rollOf = ({ roll_call_id: id }) => (/-\d+$/.test(id || '') ? `Roll ${id.split('-').at(-1)}` : '')

function NotableColumn({ title, items, empty }) {
  return (
    <div className="vpa-notable-col">
      <h4 className="vpa-notable-coltitle">{title}</h4>
      {items.length === 0 ? (
        <p className="vpa-notable-empty">{empty}</p>
      ) : (
        <ul className="vpa-notable-list">
          {items.map(({ vote, narration, tally }, i) => {
            // A nomination has no bill: then the question is the title, and the name of the person says what it was about.
            const { question, description } = vote.roll_call || {}
            const about = vote.bill?.title ? question : description
            return (
              <li className="vpa-notable-item" key={vote.roll_call_id || i}>
                <span className="vpa-notable-bill">{vote.bill?.title || question || 'A vote without a title on record'}</span>
                {about && <span className="vpa-notable-about">{about}</span>}
                <span className="vpa-notable-narration">{narration}</span>
                <span className="vpa-notable-stats">
                  {[tally && `${tally.yes} yes, ${tally.no} no`, rollOf(vote), vote.voted_at && recordDate(vote.voted_at)].filter(Boolean).join(' · ')}
                </span>
              </li>
            )
          })}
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
            <strong>The first number</strong> is the percentage of yes or no votes
            that went the way a fixed calculation expected. The calculation
            combines up to three things:
          </p>
          <ul>
            <li><strong>Party majority direction</strong>: how most of the member's party, or of the one they caucus with, voted on that roll call (weight 60%). An even split says nothing.</li>
            <li><strong>Donor-industry direction</strong>: when the bill's policy area is a topic of one of the member's five largest donor industries, uses how the member voted more often on that policy area in these same votes (weight 25%). Fewer than three of them, or as many of one as of the other, say nothing. The donors are the up to 30 with the most under one name, among the largest contributions to the main campaign committee: up to 100 from people and organizations and up to 100 from other political committees.</li>
            <li><strong>District lean</strong>: compares the vote with the district's 2024 presidential lean relative to the member's party (weight 15%).</li>
          </ul>
          <p>
            When one of them is missing, the others count for more. A total of 0.5 or more
            means yes is expected. The party outweighs
            the other two together, so they decide only where the party was evenly split,
            its votes are not known yet or it is not compared, and the district, which goes by the party, never decides alone.
            The donors' topics are worked out from the votes they are then compared with,
            so this describes what happened and forecasts nothing.
          </p>
          <p>
            <strong>The closest votes</strong> are in order of how many votes lay between yes
            and no, then the most recent first. One column lists those where the member voted
            with most of the party, the other those where they voted against it.
            No AI is involved.
          </p>
          <p>
            <strong>Data sources:</strong> Congress.gov (roll-call votes, bills, policy areas),
            FEC via the Campaign Finance section (donor industries), and who won each state in
            the 2024 election for president. For House districts we have that of eight so far,
            as The Downballot and Wikipedia give it.
          </p>
          <p>
            <strong>About the wording:</strong> Each sentence is built directly from the recorded
            position and how most of the party voted. No AI writes or interprets them.
          </p>
        </div>
        <button type="button" className="vpa-modal-close btn-outline" onClick={onClose}>Close</button>
      </div>
    </div>
  )
}
