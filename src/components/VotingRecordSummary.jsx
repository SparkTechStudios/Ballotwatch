import { useEffect, useState } from 'react'
import { getMemberDashboardData } from '../services/supabaseVotes'
import { computePartyCrossover } from '../services/votingPatterns'
import { getVotingIdeology } from '../services/voteviewIdeology'
import '../styles/VotingRecordSummary.css'
import Term from './Term'
import { partyAgreement } from '../../shared/latestMemberStats.js'

const CORRECTION_URL = 'https://github.com/Shoberman2/politalapp/issues/new?template=data_correction.yml'

function partyName(party) {
  const normalized = String(party || '').toLowerCase()
  if (normalized.startsWith('d')) return 'Democratic'
  if (normalized.startsWith('r')) return 'Republican'
  if (normalized.startsWith('i')) return 'Independent'
  return party || 'Not listed'
}

export default function VotingRecordSummary({ bioguideId, party, displayName }) {
  const [state, setState] = useState({ loading: true, data: null, ideology: null })

  useEffect(() => {
    let active = true

    Promise.allSettled([
      getMemberDashboardData(bioguideId),
      getVotingIdeology(bioguideId),
    ]).then(([dashboardResult, ideologyResult]) => {
      if (!active) return
      setState({
        loading: false,
        data: dashboardResult.status === 'fulfilled' ? dashboardResult.value : null,
        ideology: ideologyResult.status === 'fulfilled' ? ideologyResult.value : null,
      })
    })

    return () => { active = false }
  }, [bioguideId])

  if (state.loading) {
    return (
      <section className="pol-record-summary" aria-label="Loading voting history summary">
        <div className="pol-record-skeleton" />
      </section>
    )
  }

  const stats = state.data?.stats
  const ideology = state.ideology
  // Every figure here is about one Congress: the one the totals are from, or
  // that of the newest vote. The votes read can go back into the one before.
  const congressOf = (vote) => Number(String(vote.roll_call_id || '').split('-')[1]) || 0
  const read = state.data?.votes || []
  const congress = stats?.congress || Math.max(0, ...read.map(congressOf))
  const votes = congress ? read.filter((vote) => congressOf(vote) === congress) : read
  const shownCongress = congress || ideology?.congress
  const crossover = computePartyCrossover({ bioguideId, partyCode: party, votes })
  // A vote whose position is null is a vote for Speaker whose name is not on
  // record yet: neither cast nor missed, so it is in neither count.
  const known = votes.filter(vote => vote.position != null)
  const votesCast = stats
    ? (stats.not_voting_count == null
      ? (stats.yea_count || 0) + (stats.nay_count || 0) + (stats.present_count || 0)
      : (stats.total_votes || 0) - stats.not_voting_count)
    : known.filter(vote => vote.position !== 'Not Voting').length
  const totalVotes = stats?.total_votes || known.length
  const participation = totalVotes > 0 ? Math.round((votesCast / totalVotes) * 100) : null

  return (
    <section className="pol-record-summary" aria-labelledby="record-summary-title">
      <div className="pol-record-heading-row">
        <h2 id="record-summary-title" className="pol-section-title">The Record, Up Front</h2>
        {shownCongress && <span className="pol-record-congress">{shownCongress}th Congress</span>}
      </div>

      <div className="pol-record-grid">
        <div className="pol-ideology-summary">
          <strong className="pol-ideology-label">
            {ideology?.label || 'Ideology estimate unavailable'}
          </strong>
          <div className="pol-ideology-scale" aria-label={ideology?.available ? `${ideology.label}, ${ideology.confidence} confidence` : ideology?.label}>
            <span className="pol-ideology-line">
              {ideology?.placement != null && (
                <span className="pol-ideology-marker" style={{ left: `${ideology.placement}%` }} />
              )}
            </span>
            <span className="pol-ideology-endpoints"><span>Liberal</span><span>Conservative</span></span>
          </div>
          <div className="pol-record-source-line">
            <span>Official party: {partyName(party)}</span>
            {ideology?.available && <span>{ideology.confidence} model confidence{ideology.congress !== shownCongress && `, from the ${ideology.congress}th Congress`}</span>}
          </div>
        </div>

        <dl className="pol-record-stats">
          <div><dt><Term id="rollCall">Recorded votes</Term></dt><dd>{totalVotes || 'Not listed'}</dd></div>
          <div><dt><Term def="The share of recorded votes where this member actually voted yes, no, present or for a Speaker candidate, instead of missing the vote." label="Participation">Participation</Term></dt><dd>{participation == null ? 'Not listed' : `${participation}%`}</dd></div>
          <div><dt><Term id="voteWithParty">Votes with own party</Term></dt><dd>{partyAgreement(stats) === null ? 'Not listed' : `${partyAgreement(stats)}%`}</dd></div>
          <div><dt><Term def="How often this member voted the opposite way from most of their own party." label="Different from party">Breaks from party</Term></dt><dd>{crossover.substantiveCount ? `${crossover.crossoverRate}%` : 'Not listed'}</dd></div>
        </dl>
      </div>

      <details className="pol-record-method">
        <summary>How this estimate works</summary>
        <div className="pol-record-method-body">
          <p>
            Voteview estimates a member’s position from recorded congressional roll calls.
            BallotWatch translates its modern first dimension into a plain-language range;
            {ideology?.votes ? ` this estimate uses ${ideology.votes.toLocaleString()} Voteview-coded votes.` : ' no label is shown without enough coded votes.'}
          </p>
          <p>
            This is BallotWatch analysis, not an official affiliation or self-identification.
            Narrower labels such as “populist” or “neoconservative” are not inferred from party
            alone because this model does not measure those ideas reliably.
          </p>
          <p>
            <a href={ideology?.methodologyUrl || 'https://voteview.com/articles/data_help_members'} target="_blank" rel="noopener noreferrer">Read the Voteview methodology</a>
            {' · '}
            <a href={CORRECTION_URL} target="_blank" rel="noopener noreferrer">Request a source-linked correction</a>
          </p>
        </div>
      </details>
    </section>
  )
}
