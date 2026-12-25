import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { track } from '@vercel/analytics'
import { getMemberRecord, recordFromPrerender } from '../services/memberRecord'
import {
  RECORD_VOTE_LIMIT,
  ordinalCongress,
  partyLetter,
  recordDate,
  recordHeadline,
  recordOgImagePath,
  recordPath,
  recordSeatCode,
  recordSeatTitle,
  recordSummary,
} from '../../shared/memberRecord.js'
import { resolveMemberImageUrl, handleMemberPhotoError } from '../utils/memberImage'
import { copyTextToClipboard } from '../utils/clipboard'
import { canNativeShare, recordShareLinks } from '../utils/recordShare'
import { toStateName } from '../utils/states'
import { bioguideFromSegment, memberPath } from '../../shared/memberSlug.js'
import { sayPosition } from '../../shared/voteWords.js'
import SEO from './SEO'
import '../styles/RollCall.css'
import '../styles/MemberRecord.css'
import Term, { InfoDot } from './Term'

const SITE = 'https://www.ballotwatch.io'

const longDate = (d) => d ? new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : ''
// Counted anonymously: the member's public bioguide id and the channel name.
// Nothing about the reader, and never the share text.
function countShare(member, channel) {
  try {
    track('record_shared', { member: String(member || ''), channel })
  } catch {
    // Analytics must never break the page.
  }
}

const positionClass = (p) => `rc-position rc-position-${String(p || '').toLowerCase().replace(/\s+/g, '-')}`

// The server-rendered page embeds the record; when it is this member's, the
// first render needs no fetch.
function readEmbedded(bioguideId) {
  try {
    const el = typeof document !== 'undefined' ? document.getElementById('__bw_page') : null
    if (!el) return null
    return recordFromPrerender(JSON.parse(el.textContent || 'null'), bioguideId)
  } catch {
    return null
  }
}

function RecordSkeleton() {
  return (
    <article className="rec" aria-busy="true" aria-label="Loading the record">
      <div className="rec-head sky sky-plain">
        <div className="rec-photo" />
        <div className="rec-id">
          <div className="rec-skel rec-skel-title" />
          <div className="rec-skel rec-skel-line" />
        </div>
      </div>
      <div className="rec-skel rec-skel-block" />
      {Array.from({ length: 6 }, (_, i) => <div key={i} className="rec-skel rec-skel-row" />)}
    </article>
  )
}

export default function MemberRecord() {
  const { bioguideId: routeSegment } = useParams()
  const id = bioguideFromSegment(routeSegment)
  const [record, setRecord] = useState(() => readEmbedded(id) ?? undefined)
  const [failed, setFailed] = useState(false)
  const [photoFailed, setPhotoFailed] = useState(false)
  const [copied, setCopied] = useState(null)

  useEffect(() => {
    if (record && record.id === id) return undefined
    let cancelled = false
    setRecord(undefined)
    setFailed(false)
    getMemberRecord(id)
      .then((data) => { if (!cancelled) setRecord(data) })
      .catch((err) => {
        console.error('[MemberRecord] load failed:', err)
        if (!cancelled) { setFailed(true); setRecord(null) }
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (record === undefined) return <RecordSkeleton />

  if (record === null) {
    return (
      <div className="rc rc-error">
        <SEO title="Member not found" path={recordPath(id)} />
        <h1>{failed ? 'The record could not be loaded' : 'Member not found'}</h1>
        <p>
          {failed
            ? 'Try again in a moment.'
            : <>We don't hold a member with the id {id}. <Link to="/members">Browse members</Link>.</>}
        </p>
      </div>
    )
  }

  const r = record
  const s = r.stats
  const url = `${SITE}${recordPath(r.id, r.name)}`
  const party = partyLetter(r.party)
  const title = `${recordHeadline(r)} (${recordSeatCode(r)})`
  const description = recordSummary(r, toStateName).slice(0, 200)

  const shareTitle = recordHeadline(r)
  const shareLinks = recordShareLinks({ url, title: shareTitle, text: description })
  const nativeShare = canNativeShare()

  const copy = async () => {
    const ok = await copyTextToClipboard(url)
    if (ok) countShare(r.id, 'copy')
    setCopied(ok ? 'Link copied' : 'Copy failed; the link is in the address bar')
    setTimeout(() => setCopied(null), 2500)
  }

  const share = async () => {
    try {
      await navigator.share({ title: shareTitle, url })
      countShare(r.id, 'native')
    } catch (err) {
      // Closing the share sheet is not an error; anything else falls back to copying.
      if (err?.name !== 'AbortError') copy()
    }
  }

  return (
    <article className="rec">
      <SEO title={title} description={description} path={recordPath(r.id, r.name)} type="profile" image={`${SITE}${recordOgImagePath(r.id)}`} />

      <header className="rec-head sky sky-plain">
        {!photoFailed ? (
          <img
            className="rec-photo"
            src={resolveMemberImageUrl(r.id, r.photo_url)}
            alt={r.name}
            width="190"
            height="231"
            onError={(e) => handleMemberPhotoError(e, r.id, () => setPhotoFailed(true))}
          />
        ) : (
          <div className="rec-photo rec-photo-empty" aria-hidden="true">{r.name.split(' ').map((n) => n[0]).join('').slice(0, 2)}</div>
        )}
        <div className="rec-id">
          <h1 className="rec-name">{r.name}</h1>
          <p className="rec-seat">
            {recordSeatTitle(r)} · {toStateName(r.state)}{r.district ? <> <Term id="district">district</Term> {r.district}</> : ''} · {r.chamber === 'senate' ? 'Senate' : 'House'} ·{' '}
            <span className={`rec-party rec-party-${party.toLowerCase()}`}>{party}</span><InfoDot id="party" />
          </p>
          {r.servingSince && r.congress && (
            <p className="rec-since">Serving in the {ordinalCongress(r.congress)} Congress since {longDate(r.servingSince)}</p>
          )}
          <div className="rec-actions">
            <Link className="rc-action-btn btn-primary" to={memberPath(r.id, r.name)}>Full record</Link>
            {nativeShare && <button type="button" className="rc-action-btn btn-outline" onClick={share}>Share</button>}
            <button type="button" className="rc-action-btn btn-outline" onClick={copy}>Copy link</button>
            <span className="rec-copied" role="status" aria-live="polite">{copied || ''}</span>
          </div>
        </div>
      </header>

      {s ? (
        <dl className="rec-facts">
          <div><dt><Term id="rollCall">Recorded votes</Term>, {ordinalCongress(s.congress)} Congress</dt><dd>{s.total}</dd></div>
          <div><dt>Times they voted</dt><dd>{s.cast}</dd></div>
          <div><dt><Term id="notVoting">Not voting</Term></dt><dd>{s.notVoting} <span className="rec-facts-sub">({s.notVotingPct}%)</span></dd></div>
        </dl>
      ) : (
        <p className="rec-note">Vote totals for the current Congress are not available yet.</p>
      )}

      <section className="rec-section">
        <h2 className="rec-title">
          {r.voteCount ? `${r.recentVotes.length} Most Recent Recorded Vote${r.recentVotes.length === 1 ? '' : 's'}` : 'Recorded Votes'}
        </h2>
        {r.voteCount === 0 ? (
          <p className="rec-note">No recorded votes for {r.name} in BallotWatch data yet. A member who took office recently may not have voted on a roll call yet.</p>
        ) : (
          <>
            {r.thin && <p className="rec-note">{r.name} has {r.voteCount} recorded vote{r.voteCount === 1 ? '' : 's'} so far. All are shown.</p>}
            <ul className="rec-table">
              {r.recentVotes.map((v, i) => (
                <li key={v.roll_call_id}>
                  <div>
                    {v.bill?.title && <p className="rec-vote-title">{v.bill.title.length > 110 ? `${v.bill.title.slice(0, 109).trimEnd()}…` : v.bill.title}</p>}
                    <p className="rec-vote-q">
                      {v.path ? <Link className="rec-vote-link" to={v.path}>{v.question || 'Recorded vote'}</Link> : (v.question || 'Recorded vote')}
                      {i === 0 && <InfoDot id="question" label="What was voted on" />}
                      {v.bill && <> <Link className="rec-bill" to={v.bill.path}>{v.bill.label}</Link></>}
                    </p>
                    <p className="rec-vote-meta">
                      <span>{recordDate(v.voted_at)}</span>
                      {v.tally && <span>{v.tally.yea} yes, {v.tally.nay} no</span>}
                      <span className="rec-result">
                        {v.result
                          ? <span className={`rc-result rc-result-${v.resultKind || ''}`}>{v.result}</span>
                          : <span className="rec-muted">Not derived</span>}
                        {i === 0 && <InfoDot id="voteResult" label="Result" />}
                      </span>
                      {v.source_url && /^https?:\/\//i.test(v.source_url) && (
                        <a className="rec-src" href={v.source_url} target="_blank" rel="noopener noreferrer">{v.chamber === 'Senate' ? 'Senate' : 'Clerk'}</a>
                      )}
                    </p>
                  </div>
                  <strong className={positionClass(v.position)} aria-label={`Voted ${sayPosition(v.position)}`}>{sayPosition(v.position)}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <nav className="rec-share" aria-label="Share this record">
        <span className="rec-share-label">Share on</span>
        <ul>
          {shareLinks.map((l) => (
            <li key={l.channel}>
              <a
                href={l.href}
                {...(l.channel === 'email' ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
                onClick={() => countShare(r.id, l.channel)}
              >
                {l.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <footer className="rec-colophon">
        <p>
          Every member's card uses this same template and the same facts. The votes listed are the {RECORD_VOTE_LIMIT} most
          recent on record, not a selection. Results are derived from the official tally and the question.
        </p>
        <p>
          {r.updatedAt ? `Data recorded through ${longDate(r.updatedAt)}. ` : ''}Sources:{' '}
          <a href={r.sources.congressGov} target="_blank" rel="noopener noreferrer">Congress.gov</a> ·{' '}
          <a href={r.sources.bioguide} target="_blank" rel="noopener noreferrer">Bioguide</a> ·{' '}
          <a href={r.sources.chamberVotes} target="_blank" rel="noopener noreferrer">{r.chamber === 'senate' ? 'Senate.gov roll call votes' : 'House Clerk roll call votes'}</a> ·{' '}
          <Link to="/methodology">Methodology</Link>
        </p>
      </footer>
    </article>
  )
}
