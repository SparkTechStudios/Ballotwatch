import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getFloorSchedule, SENATE_NOTE } from '../services/floorSchedule'
import { getRecentFloorVotes, rollCallHref } from '../services/floorVotes'
import { officialRollCallUrl, parseRollCallId, resultKind, TIED } from '../../api/_lib/rollCallResult.js'
import { howFar, SCHEDULE_LINE, tellRepLine, VOTES_NOT_CHECKED } from '../../shared/scheduleWords.js'
import { congressGovBillUrl } from '../utils/tellYourRepDraft'
import { InfoDot } from './Term'
import { candidateLine } from '../../shared/namedBallot.js'
import '../styles/ThisWeekOnFloor.css'

// "This week on the floor": what the House has scheduled (from the Majority
// Leader's weekly XML on docs.house.gov) beside what either chamber just
// recorded. Rows only ever come from those two sources; while loading we show
// skeletons, and when a source is empty we say so plainly.

const HOUSE_FLOOR_HOME = 'https://docs.house.gov/floor/'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "2026-09-14" -> "Sep 14" without a timezone shift.
export function weekLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '')
  if (!m) return iso || ''
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`
}

const RESULT_CLASS = { passed: 'pass', failed: 'fail' }
const resultClass = (result) => `twof-result twof-result--${RESULT_CLASS[resultKind(result)] || 'neutral'}`

function SkeletonRows({ count }) {
  return Array.from({ length: count }, (_, i) => (
    <li key={i} className="twof-row twof-row--skeleton" aria-hidden="true">
      <span className="twof-skel twof-skel--num" />
      <span className="twof-skel twof-skel--text" />
      <span className="twof-skel twof-skel--meta" />
    </li>
  ))
}

// How the House voted on a scheduled bill. A vote on a step (an amendment,
// sending the bill back) is named, because its result is not the bill's.
function ScheduledVote({ vote }) {
  return (
    <>
      {!vote.on_passage && vote.question && <span className="twof-state">{vote.question}</span>}
      {vote.result
        ? <span className={resultClass(vote.result)}>{vote.result}</span>
        : <span className="twof-state">Voted on {weekLabel(vote.voted_at)}</span>}
      {vote.tally && <span className="twof-tally">{vote.tally.yea} yes, {vote.tally.nay} no</span>}
      <Link className="twof-num" to={vote.path}>House Roll {parseRollCallId(vote.roll_call_id).roll}</Link>
    </>
  )
}

const STEP_CLASS = { passed: resultClass('Passed'), failed: resultClass('Failed'), open: 'twof-state twof-state--pending' }

// A scheduled item leads with the bill's title and ends with how the House
// voted and how far the bill got since, or that no vote is recorded yet. When
// the votes could not be checked (`vote` is undefined) it says neither.
function ScheduledRow({ item, rowRef }) {
  const number = item.label || 'No number'
  const congressUrl = item.billId && congressGovBillUrl(...item.billId.split('-'))
  return (
    <li className="twof-row twof-row--scheduled" ref={rowRef} tabIndex={rowRef && -1}>
      <p className="twof-title">{item.title || 'Untitled floor item'}</p>
      <div className="twof-row-head">
        {item.billHref
          ? <Link className="twof-num" to={item.billHref}>{number}</Link>
          : <span className="twof-num twof-num--plain">{number}</span>}
        {item.category && <span className="twof-cat">{item.category}</span>}
      </div>
      <div className="twof-row-foot">
        {item.vote && <ScheduledVote vote={item.vote} />}
        {howFar(item.vote, item.steps).map(({ step, text }) => <span key={text} className={STEP_CLASS[step] || 'twof-state'}>{text}</span>)}
        {item.tellRepHref && <Link className="twof-tell" to={item.tellRepHref}>{tellRepLine(item.vote, item.steps)}</Link>}
        <span className="twof-srcs">
          {congressUrl && <a className="twof-src" href={congressUrl} target="_blank" rel="noopener noreferrer">Congress.gov</a>}
          <a className="twof-src" href={item.sourceUrl} target="_blank" rel="noopener noreferrer">docs.house.gov</a>
        </span>
      </div>
    </li>
  )
}

function RecordedRow({ vote }) {
  const href = rollCallHref(vote.id)
  const text = vote.description || vote.question || ''
  const tally = vote.yea != null && vote.nay != null ? `${vote.yea} yes, ${vote.nay} no` : candidateLine(vote.candidates)
  return (
    <li className="twof-row twof-row--recorded">
      {text && <p className="twof-title">{text}</p>}
      <div className="twof-row-head">
        {href
          ? <Link className="twof-num" to={href}>{vote.chamber} {vote.number != null ? `Roll ${vote.number}` : 'roll call'}</Link>
          : <span className="twof-num twof-num--plain">{vote.chamber}</span>}
        {vote.bill && <Link className="twof-bill" to={vote.bill.href}>{vote.bill.display}</Link>}
      </div>
      <div className="twof-row-foot">
        {vote.result && <span className={resultClass(vote.result)}>{vote.result}</span>}
        {tally && <span className="twof-tally">{tally}</span>}
        {vote.result === TIED && <a className="twof-src" href={officialRollCallUrl(vote.id)} target="_blank" rel="noopener noreferrer">Official record</a>}
      </div>
    </li>
  )
}

// The first `limit` items, and the rest of the House's list after "Show all".
// The button goes away then, so the first new row takes the focus from it.
function ScheduledColumn({ schedule, limit }) {
  const [whole, setWhole] = useState(false)
  const firstNew = useRef(null)
  useEffect(() => { if (whole) firstNew.current?.focus() }, [whole])
  if (schedule === undefined) {
    return <ul className="twof-list" aria-busy="true" aria-label="Loading the House floor schedule"><SkeletonRows count={Math.min(limit, 4)} /></ul>
  }
  if (schedule === null) {
    return (
      <p className="twof-empty">
        The House floor schedule couldn’t be loaded right now. The official copy is on{' '}
        <a href={HOUSE_FLOOR_HOME} target="_blank" rel="noopener noreferrer">docs.house.gov</a>.
      </p>
    )
  }

  const [thisWeek, nextWeek] = schedule.weeks
  const published = schedule.weeks.filter((w) => w.status === 'published' && w.items.length)
  if (!published.length) {
    return (
      <p className="twof-empty">
        No floor schedule published for this week
        {thisWeek ? <> (week of <span className="twof-mono">{weekLabel(thisWeek.week)}</span>)</> : null}.
        {' '}The House may not be meeting this week.{' '}
        <a href={thisWeek?.sourceUrl || HOUSE_FLOOR_HOME} target="_blank" rel="noopener noreferrer">Check docs.house.gov</a>
      </p>
    )
  }

  const all = published.flatMap((w) => w.items)
  const total = all.length
  let remaining = whole ? total : limit
  const groups = []
  for (const w of published) {
    if (remaining <= 0) break
    const shown = w.items.slice(0, remaining)
    remaining -= shown.length
    groups.push({ week: w, shown })
  }
  const notChecked = groups.some(({ shown }) => shown.some((item) => item.billId && item.vote === undefined))

  return (
    <>
      {notChecked && <p className="twof-note">{VOTES_NOT_CHECKED}</p>}
      {thisWeek && thisWeek.status !== 'published' && (
        <p className="twof-note">Nothing published for this week (<span className="twof-mono">{weekLabel(thisWeek.week)}</span>).</p>
      )}
      {groups.map(({ week, shown }) => (
        <div className="twof-week" key={week.week}>
          <p className="twof-week-label">
            {week === nextWeek ? 'Next week' : 'This week'} · week of <span className="twof-mono">{weekLabel(week.week)}</span>
          </p>
          <ul className="twof-list">
            {shown.map((item) => <ScheduledRow key={item.id} item={item} rowRef={item === all[limit] ? firstNew : undefined} />)}
          </ul>
        </div>
      ))}
      {!whole && total > limit && (
        <p className="twof-all"><button type="button" className="btn-outline" onClick={() => setWhole(true)}>Show all {total}</button></p>
      )}
    </>
  )
}

function RecordedColumn({ votes, limit }) {
  if (votes === undefined) {
    return <ul className="twof-list" aria-busy="true" aria-label="Loading recorded votes"><SkeletonRows count={Math.min(limit, 4)} /></ul>
  }
  if (!votes || !votes.length) {
    return <p className="twof-empty">No recorded votes to show right now.</p>
  }
  return (
    <ul className="twof-list">
      {votes.slice(0, limit).map((v) => <RecordedRow key={v.id} vote={v} />)}
    </ul>
  )
}

// `showHeader={false}` drops the H2 when the page already has its
// own title (the /this-week hero).
export default function ThisWeekOnFloor({ limit = 6, showRecorded = true, showHeader = true }) {
  // undefined = loading, null = failed/none, otherwise data.
  const [schedule, setSchedule] = useState(undefined)
  const [votes, setVotes] = useState(undefined)

  useEffect(() => {
    let cancelled = false
    getFloorSchedule().then((s) => { if (!cancelled) setSchedule(s ?? null) }, () => { if (!cancelled) setSchedule(null) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!showRecorded) return undefined
    let cancelled = false
    getRecentFloorVotes(Math.max(16, limit * 2)).then(
      (data) => {
        if (cancelled) return
        const usable = (data?.votes || []).filter((v) => v.description || v.question || v.bill)
        setVotes(usable)
      },
      () => { if (!cancelled) setVotes(null) },
    )
    return () => { cancelled = true }
  }, [showRecorded, limit])

  return (
    <section
      className={`twof${showRecorded ? '' : ' twof--single'}`}
      {...(showHeader ? { 'aria-labelledby': 'twof-heading' } : { 'aria-label': 'This week on the floor' })}
    >
      {showHeader && (
        <header className="twof-header">
          <h2 id="twof-heading" className="twof-heading">Coming Up, And Just Decided</h2>
        </header>
      )}
      <div className="twof-grid">
        <div className="twof-col twof-col--scheduled">
          <h3 className="twof-col-title">Scheduled<InfoDot def="Bills the House plans to take up this week. Being listed means a vote may happen, not that it will." label="Scheduled" glossaryLink={false} /></h3>
          <p className="twof-col-sub">{SCHEDULE_LINE}</p>
          <ScheduledColumn schedule={schedule} limit={limit} />
          <p className="twof-footnote">{SENATE_NOTE}</p>
        </div>
        {showRecorded && (
          <div className="twof-col twof-col--recorded">
            <h3 className="twof-col-title">Recorded<InfoDot id="rollCall" label="Recorded votes" /></h3>
            <p className="twof-col-sub">Already decided. Each one shows the result and the count.</p>
            <RecordedColumn votes={votes} limit={limit} />
          </div>
        )}
      </div>
    </section>
  )
}
