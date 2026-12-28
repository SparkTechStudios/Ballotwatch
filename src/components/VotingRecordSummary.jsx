import { useEffect, useState } from 'react'
import { getMemberDashboardData } from '../services/supabaseVotes'
import { computePartyCrossover } from '../services/votingPatterns'
import { getVotingIdeology } from '../services/voteviewIdeology'
import '../styles/VotingRecordSummary.css'
import Term, { InfoDot } from './Term'
import { partyAgreement } from '../../shared/latestMemberStats.js'
import { CAUCUS_OVERRIDES, caucusNote, votesComparedWith } from '../../shared/caucus.js'
import { congressFirstDay, longDate } from '../../shared/memberService.js'
import { getSeatedCongress } from '../../shared/congressCalendar.js'
import { normalizePosition, ordinalCongress } from '../../shared/memberRecord.js'
import { sharePhrase, wholePercent } from '../../shared/percent.js'

const CORRECTION_URL = 'https://github.com/Shoberman2/politalapp/issues/new?template=data_correction.yml'

function partyName(party) {
  const normalized = String(party || '').toLowerCase()
  if (normalized.startsWith('d')) return 'Democratic'
  if (normalized.startsWith('r')) return 'Republican'
  if (normalized.startsWith('i')) return 'Independent'
  return party || 'Not listed'
}

const number = (n) => Number(n).toLocaleString('en-US')
const votesWord = (n, what) => `${number(n)} ${what}${n === 1 ? '' : 's'}`

/** What a Congress covers: "since January 3, 2025", or both days once it is over. */
function congressPeriod(congress, now = new Date()) {
  const from = longDate(congressFirstDay(congress))
  return congress >= getSeatedCongress(now) ? `since ${from}` : `${from} to ${longDate(congressFirstDay(Number(congress) + 1))}`
}

// A vote for Speaker is by name: in the total, a vote cast, and no yes or no.
function countsFromTotals(stats) {
  const [total, yes, no, present] = [stats.total_votes, stats.yea_count, stats.nay_count, stats.present_count].map((n) => Number(n) || 0)
  const missed = stats.not_voting_count == null ? Math.max(0, total - yes - no - present) : Number(stats.not_voting_count) || 0
  return { total, yes, no, present, missed, byName: Math.max(0, total - yes - no - present - missed), unknown: 0 }
}

// A vote whose position is null is neither cast nor missed: a vote for Speaker
// whose name is not on record yet, or any House vote that may be one while the
// questions cannot be read. It is counted by itself.
function countsFromVotes(votes) {
  const said = votes.map((vote) => normalizePosition(vote.position)).filter(Boolean)
  const of = (position) => said.filter((each) => each === position).length
  const [yes, no, present, missed] = ['Yea', 'Nay', 'Present', 'Not Voting'].map(of)
  return { total: votes.length, yes, no, present, missed, byName: said.length - yes - no - present - missed, unknown: votes.length - said.length }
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
        data: dashboardResult.status === 'fulfilled' ? dashboardResult.value : { unread: true },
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
  const count = stats ? countsFromTotals(stats) : countsFromVotes(votes)
  // The totals are counted over the whole Congress every night. The votes read
  // are only the newest ones, so a figure from them never stands beside a total.
  const others = votesComparedWith(bioguideId, party)
  const crossover = stats ? null : computePartyCrossover({ bioguideId, partyCode: party, votes })
  // An even split counts as in the totals: a vote that did not go with most of the party. A vote on which it is not known how
  // the party voted would make every share wrong.
  const compared = count.yes + count.no
  const isKnown = !stats && others && compared > 0 && votes.every((vote) => vote.roll_call_stats || !/^(yea|yes|nay|no)$/i.test(vote.position || ''))
  const withParty = stats ? partyAgreement(stats, { id: bioguideId, party })
    : isKnown ? wholePercent(crossover.substantiveCount - crossover.crossoverCount, compared) : null
  const over = !shownCongress ? '' : !stats && state.data?.complete === false && votes.length === read.length
    ? `The newest ${votes.length} votes in the ${ordinalCongress(shownCongress)} Congress`
    : `${ordinalCongress(shownCongress)} Congress, ${congressPeriod(shownCongress)}`
  const cast = count.total - count.missed - count.unknown
  const rows = [
    ['Yes', count.yes], ['No', count.no], ['Present', count.present],
    ...(count.byName ? [['For Speaker, by name', count.byName]] : []),
    [<Term key="missed" id="notVoting">Missed</Term>, count.missed],
    ...(count.unknown ? [['Not known just now', count.unknown]] : []),
  ]
  const caucus = CAUCUS_OVERRIDES[bioguideId] && `${displayName} is an independent who caucuses with the ${others} and counts with them here.`

  return (
    <section className="pol-record-summary" aria-labelledby="record-summary-title">
      <h2 id="record-summary-title" className="pol-section-title">The Record, Up Front</h2>
      {over && <p className="pol-section-label pol-record-congress">{over}</p>}

      <div className="pol-record-grid">
        {count.total > 0 ? (
          <>
            <div className="pol-record-first">
              {withParty !== null ? (
                <>
                  <p className="pol-record-lead"><strong>{withParty}%</strong> of {votesWord(compared, 'yes or no vote')} went with most {others}<InfoDot id="voteWithParty" /></p>
                  <p className="pol-record-note">
                    {withParty < 100 && `The rest went against them, or the ${others} were evenly split. `}
                    {caucus ? `${caucus} ` : caucusNote(party) && `${caucusNote(party)} `}
                    This describes the record. It is not a grade.
                  </p>
                </>
              ) : (
                <>
                  <p className="pol-record-lead"><strong>{number(cast)}</strong> of {votesWord(count.total, 'recorded vote')} cast{count.unknown > 0 && `, and ${number(count.unknown)} not known just now`}</p>
                  <p className="pol-record-note">
                    {others
                      ? count.yes + count.no > 0 ? `How other ${others} voted is not known for all of these votes just now, so there is nothing to compare with.` : `There is no yes or no vote yet to compare with other ${others}.`
                      : `${displayName} is not compared with a party: an independent, and no party caucus is on record.`}
                  </p>
                </>
              )}
            </div>

            <div>
              <h3 className="pol-rail-h3">{withParty !== null && !count.unknown ? <>Voted In {number(cast)} Of {number(count.total)} <Term id="rollCall">Roll Calls</Term></> : <>How Those <Term id="rollCall">Roll Calls</Term> Went</>}</h3>
              <ul className="pol-record-rows">
                {rows.map(([label, n], i) => (
                  <li key={i}>
                    <span className="pol-record-row-label">{label}</span>
                    <span className="pol-ind-bar" aria-hidden="true">{n > 0 && <span className="pol-ind-fill" style={{ width: `${Math.max((n / count.total) * 100, 1)}%` }} />}</span>
                    <span className="pol-record-row-n">{number(n)}</span>
                    <span className="pol-record-row-share">{sharePhrase(n, count.total)}</span>
                  </li>
                ))}
              </ul>
              {(count.present > 0 || count.byName > 0) && <p className="pol-record-note">Voting present{count.byName > 0 ? ', or by name for a Speaker,' : ''} counts as a vote cast.</p>}
            </div>
          </>
        ) : <p className="pol-record-note">{state.data?.unread ? 'The votes could not be read just now. Load the page again in a moment.' : 'No recorded votes yet.'}</p>}

        <div className="pol-ideology-summary">
          <h3 className="pol-rail-h3">From Liberal To Conservative</h3>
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
            {ideology?.available && (
              <span>
                Estimated by Voteview{ideology.votes ? ` from ${number(ideology.votes)} votes` : ''} in the {ordinalCongress(ideology.congress)} Congress, {String(ideology.confidence).toLowerCase()} confidence
              </span>
            )}
          </div>
        </div>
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
