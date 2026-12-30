import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { getRollCall, fromPrerender } from '../services/rollCall'
import SEO from './SEO'
import TellYourRep from './TellYourRep'
import { InfoDot } from './Term'
import { useBeforePrint } from '../utils/useBeforePrint'
import VoteCrowd from './VoteCrowd'
import { toStateName } from '../utils/states'
import { plainName } from '../../shared/memberNames.js'
import { congressThumbUrl, handleMemberPhotoError } from '../utils/memberImage'
import { absentLine, ballotView, partyLine, partySplit, resultSource, sayPosition, sayVote, tieLine, UNNAMED_BALLOT, UNNAMED_MEMBERS, voteHeadline } from '../../shared/voteWords.js'
import { candidateLine, candidateOf, MAJORITY_RULE } from '../../shared/namedBallot.js'
import { officialRollCallUrl, resultKind, TIED } from '../../api/_lib/rollCallResult.js'
import { termForQuestion } from '../../shared/glossary.js'
import { voteRef } from '../utils/tellYourRepDraft'
import '../styles/RollCall.css'
import { memberPath } from '../../shared/memberSlug.js'

const ORD = (n) => { const v = n % 100; const s = ['th', 'st', 'nd', 'rd']; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}` }
const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : ''
const FIRST = 24
const SIDE = { Yea: 'yes', Nay: 'no' }
const seatText = (m) => [m.party, `${toStateName(m.state) || m.state || ''}${m.district && m.district !== '0' ? ` ${m.district}` : ''}`].filter(Boolean).join(', ')
// What the filter compares: the person named, or the official position.
const answerOf = (v) => (candidateOf(v) ? `for ${candidateOf(v)}` : v.position)

const expectedIdFor = ({ congress, chamber, session, roll }) => `${String(chamber || '').toLowerCase()}-${Number(congress)}-${Number(session)}-${Number(roll)}`

// The server-rendered page embeds its data; when it matches this route, the
// first render needs no fetch and no spinner.
function readEmbedded(expectedId) {
  try {
    const el = typeof document !== 'undefined' ? document.getElementById('__bw_page') : null
    if (!el) return null
    const data = fromPrerender(JSON.parse(el.textContent || 'null'))
    return data && data.id === expectedId ? data : null
  } catch {
    return null
  }
}

function RollCallPage() {
  const params = useParams()
  const { congress, chamber, session, roll } = params
  const expectedId = expectedIdFor(params)
  // undefined while it loads, null when there is no such vote, false when it could not be read.
  const [rc, setRc] = useState(() => readEmbedded(expectedId) ?? undefined)
  const [filter, setFilter] = useState('')
  const [position, setPosition] = useState('all')
  const [whole, setWhole] = useState(false)
  useBeforePrint(() => setWhole(true))

  useEffect(() => {
    if (rc && rc.id === expectedId) return undefined
    let cancelled = false
    setRc(undefined)
    getRollCall({ congress, chamber, session, roll })
      .then((data) => { if (!cancelled) setRc(data) })
      .catch(() => { if (!cancelled) setRc(false) })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expectedId])

  const visible = useMemo(() => {
    if (!rc) return []
    const q = plainName(filter)
    return rc.votes.filter((v) =>
      (position === 'all' || answerOf(v) === position) &&
      (!q || plainName(v.member.name).includes(q) || String(v.member.state || '').toLowerCase() === q || plainName(toStateName(v.member.state)).startsWith(q)))
  }, [rc, filter, position])

  // One stable list, so the crowd plays once and not on every keystroke.
  const crowd = useMemo(() => (rc ? rc.votes.map((v) => ({ ...v.member, vote: SIDE[v.position] || 'absent', position: v.position })) : []), [rc])

  if (rc === undefined) {
    return <div className="rc rc-loading"><div className="loading-spinner" /><p>Loading the roll call…</p></div>
  }
  if (rc === false) {
    const source = officialRollCallUrl({ congress, chamber, session, roll })
    const name = `${chamber.toLowerCase() === 'senate' ? 'Senate' : 'House'} roll call ${roll}`
    return (
      <div className="rc rc-error">
        <SEO title={name} path={`/vote/${congress}/${chamber}/${session}/${roll}`} />
        <h1>Vote Temporarily Unavailable</h1>
        <p>{name} could not be read just now. Load the page again in a moment{source && <>, or open the <a href={source} target="_blank" rel="noopener noreferrer">official record</a></>}.</p>
      </div>
    )
  }
  if (rc === null) {
    return (
      <div className="rc rc-error">
        <SEO title="Roll call not found" path={`/vote/${congress}/${chamber}/${session}/${roll}`} />
        <h1>Roll Call Not Found</h1>
        <p>We don't hold a {chamber} roll call {roll} for session {session} of the {congress}th Congress. <Link to="/bills">Browse bills</Link>.</p>
      </div>
    )
  }

  const path = `/vote/${rc.congress}/${rc.chamberKey}/${rc.session}/${rc.number}`
  const subject = rc.bill ? `${rc.bill.label}${rc.bill.title ? `: ${rc.bill.title}` : ''}` : (rc.description || '')
  const title = `${rc.chamber} Roll Call ${rc.number} (${ORD(rc.congress)} Congress)${rc.question ? `: ${rc.question}` : ''}`
  const description = `${rc.chamber} vote ${rc.number}, session ${rc.session} of the ${ORD(rc.congress)} Congress${rc.votedAt ? `, ${fmtDate(rc.votedAt)}` : ''}. ${rc.question || 'Recorded vote'}${subject ? ` on ${subject}` : ''}. ${rc.tally ? `${rc.tally.yea} yea, ${rc.tally.nay} nay${rc.result ? `, ${rc.result.toLowerCase()}` : ''}.` : rc.ballot?.recorded ? `${rc.result}: ${candidateLine(rc.ballot.candidates)}.` : ''}`
  // A first look, then everybody. A search or a filter always shows every match.
  const shown = whole || filter.trim() || position !== 'all' ? visible : visible.slice(0, FIRST)
  const headline = voteHeadline(rc)
  const party = partySplit(rc.votes, rc.party, rc.tally)
  // The election of the Speaker: a count per person instead of yes and no.
  const named = rc.ballot?.recorded ? ballotView(rc.ballot, rc.votes) : null
  const answers = named ? named.names.map((n) => [`for ${n}`, n]) : ['Yea', 'Nay'].map((p) => [p, sayPosition(p)])
  // The crowd counts itself, so it is drawn only when the members on file add
  // up to the official count. Otherwise the page shows the official numbers.
  const onSide = (side) => crowd.filter((v) => v.vote === side).length
  const senate = rc.chamberKey === 'senate' && rc.tally && rc.votes.length <= 110 && onSide('yes') === rc.tally.yea && onSide('no') === rc.tally.nay
  const questionTerm = termForQuestion(rc.question)
  const tied = tieLine(rc)
  const tellContext = {
    kind: 'vote',
    ref: voteRef({ congress: rc.congress, chamber: rc.chamberKey, session: rc.session, roll: rc.number }),
    billId: rc.bill?.id || undefined,
    label: `${rc.chamber} roll call ${rc.number} (${ORD(rc.congress)} Congress, session ${rc.session})`,
    title: `${rc.question || 'Recorded vote'}${subject ? ` on ${subject}` : ''}`,
    sourceUrl: rc.sourceUrl || rc.bill?.source_url || undefined,
    href: path,
    chamber: rc.chamberKey,
    date: rc.votedAt || undefined,
    result: rc.result || undefined,
    memberVotes: Object.fromEntries(rc.votes.map((v) => [v.member.id, v.position])),
    memberCandidates: Object.fromEntries(rc.votes.filter(candidateOf).map((v) => [v.member.id, candidateOf(v)])),
  }

  const absent = rc.tally || rc.ballot
  const absentTerms = <>{absent?.present ? <InfoDot id="present" /> : null}{absent?.notVoting ? <InfoDot id="notVoting" /> : null}</>
  const asked = questionTerm ? <InfoDot id={questionTerm} /> : <InfoDot id="question" label="What this vote decided" />

  return (
    <article className="rc">
      <SEO title={title.slice(0, 110)} description={description.slice(0, 200)} path={path} type="article" />

      <header className="rc-masthead sky sky-long">
        <h1 className="rc-title">{headline.title}{headline.billLeads ? null : asked}</h1>
        <p className="rc-standfirst">
          {headline.billLeads
            ? <>{headline.asked}{asked}{rc.bill && <> on <Link to={rc.bill.href}>{rc.bill.label}</Link></>}</>
            : rc.bill ? <>On <Link to={rc.bill.href}>{rc.bill.label}</Link>{(rc.bill.title || rc.description) && `: ${rc.bill.title || rc.description}`}</> : rc.description}
        </p>
        <p className="rc-kicker">
          {rc.chamber}{rc.votedAt ? ` · ${fmtDate(rc.votedAt)}` : ''} · Roll call {rc.number}<InfoDot id="rollCall" label="Roll call" /> · Session {rc.session}<InfoDot id="session" /> · {ORD(rc.congress)} Congress
        </p>
      </header>

      <section className="rc-tally" aria-label="The count">
        {named ? (
          <>
            <div className="rc-count rc-count-named">
              {named.lead.map((c, i) => (
                <div key={c.candidate}><p className="crowd-count rc-candidate"><span>{c.votes}</span> <span className="crowd-word">{c.candidate}</span></p><p className="crowd-who">{c.who}{c.who && i === 0 && <InfoDot id="partySplit" />}</p></div>
              ))}
              {named.rest && <p className="rc-absent rc-others">{named.rest}</p>}
              {absentLine(rc.ballot) && <p className="rc-absent">{absentLine(rc.ballot)}{absentTerms}</p>}
            </div>
            <p className={`rc-result rc-result-${resultKind(rc.result)}`}>{rc.result}<InfoDot def={MAJORITY_RULE} label={rc.result} /></p>
            {named.note && <p className="rc-note">{named.note}</p>}
          </>
        ) : rc.ballot ? (
          <p className="rc-note">{UNNAMED_BALLOT}</p>
        ) : rc.tally ? (
          <>
            {senate ? (
              <VoteCrowd
                votes={crowd}
                yesLine={partyLine(party, 'yea')}
                noLine={partyLine(party, 'nay')}
                absentLine={absentLine(rc.tally)}
                terms={{ yes: <InfoDot id="yea" />, no: <InfoDot id="nay" />, split: <InfoDot id="partySplit" />, absent: absentTerms }}
              />
            ) : (
              <div className="rc-count">
                <div><p className="crowd-count rc-yea"><span>{rc.tally.yea}</span> <span className="crowd-word">Yes<InfoDot id="yea" /></span></p><p className="crowd-who">{partyLine(party, 'yea')}{partyLine(party, 'yea') && <InfoDot id="partySplit" />}</p></div>
                <div><p className="crowd-count rc-nay"><span>{rc.tally.nay}</span> <span className="crowd-word">No<InfoDot id="nay" /></span></p><p className="crowd-who">{partyLine(party, 'nay')}</p></div>
                <div className="rc-tally-bar" aria-hidden="true">
                  <span className="rc-tally-yea" style={{ flexGrow: rc.tally.yea }} />
                  <span className="rc-tally-nay" style={{ flexGrow: rc.tally.nay }} />
                </div>
                {absentLine(rc.tally) && <p className="rc-absent">{absentLine(rc.tally)}{absentTerms}</p>}
              </div>
            )}
            {rc.result && (
              <p className={`rc-result rc-result-${resultKind(rc.result) || ''}`}>{rc.result}<InfoDot id="voteResult" label={rc.result} /></p>
            )}
            {tied && (
              <p className="rc-tie">{rc.result === TIED && rc.sourceUrl ? <a href={rc.sourceUrl} target="_blank" rel="noopener noreferrer">{tied}</a> : tied}</p>
            )}
          </>
        ) : (
          <p className="rc-muted">Tally not yet recorded.</p>
        )}
        <div className="rc-actions">
          {rc.sourceUrl && <a className="rc-action-btn btn-outline btn-sm" href={rc.sourceUrl} target="_blank" rel="noopener noreferrer">Official record</a>}
          {rc.bill?.source_url && <a className="rc-action-btn btn-outline btn-sm" href={rc.bill.source_url} target="_blank" rel="noopener noreferrer">Bill on Congress.gov</a>}
        </div>
      </section>

      <TellYourRep context={tellContext} />

      <section className="rc-section">
        <h2 className="rc-section-title">How Each Member Voted</h2>

        {rc.ballot && !named ? (
          <p className="rc-note">{rc.sourceUrl ? <a href={rc.sourceUrl} target="_blank" rel="noopener noreferrer">{UNNAMED_MEMBERS}</a> : UNNAMED_MEMBERS}</p>
        ) : rc.votes.length ? (
          <>
            <div className={named ? 'rc-filter rc-filter-named' : 'rc-filter'}>
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter by name or state"
                aria-label="Filter members by name or state"
              />
              <div className="rc-filter-positions" role="group" aria-label="Filter by vote">
                {[['all', 'All'], ...answers, ['Present', sayPosition('Present')], ['Not Voting', sayPosition('Not Voting')]].map(([p, label]) => (
                  <button key={p} type="button" aria-pressed={position === p} className={position === p ? 'btn-toggle is-active' : 'btn-toggle'} onClick={() => setPosition(p)}>{label}</button>
                ))}
              </div>
            </div>
            <ul className={named ? 'rc-list rc-list-named' : 'rc-list'}>
              {shown.map((v, i) => (
                <li key={v.member.id}>
                  <img
                    src={senate ? `/faces/${v.member.id}.webp` : congressThumbUrl(v.member.id)} width="56" height="56" alt="" loading="lazy"
                    onError={(e) => {
                      const el = e.currentTarget
                      if (senate && !el.dataset.big) { el.dataset.big = '1'; el.src = congressThumbUrl(v.member.id) } else handleMemberPhotoError(e, v.member.id, (img) => { img.style.visibility = 'hidden' })
                    }}
                  />
                  <span><Link to={memberPath(v.member.id, v.member.name)}>{v.member.name}</Link><small>{seatText(v.member)}{i === 0 && <InfoDot id="party" />}</small></span>
                  <strong className={`rc-position rc-position-${String(v.position).toLowerCase().replace(/\s+/g, '-')}`}>{sayVote(v)}</strong>
                </li>
              ))}
            </ul>
            {shown.length < visible.length && (
              <p className="rc-more"><button type="button" className="btn-outline" onClick={() => setWhole(true)}>Show all {visible.length}</button></p>
            )}
            {!visible.length && <p className="rc-muted">No members match that filter.</p>}
          </>
        ) : (
          <p className="rc-muted">Member-level votes for this roll call have not been ingested yet.</p>
        )}
      </section>

      <footer className="rc-colophon">
        Data from Congress.gov, the House Clerk, and the Senate. {resultSource(rc)}{' '}
        <Link to="/methodology">Methodology</Link> · <Link to="/glossary">Glossary</Link> · <a href="/llms.txt">For agents</a>
      </footer>
    </article>
  )
}

export default RollCallPage
