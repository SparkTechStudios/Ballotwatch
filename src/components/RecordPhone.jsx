import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { memberPath } from '../../shared/memberSlug.js'
import { recordPath } from '../../shared/memberRecord.js'
import { getMemberRecord } from '../services/memberRecord'
import { toStateName } from '../utils/states'
import { congressImageUrl, handleMemberPhotoError } from '../utils/memberImage'

// Three real members, one state. North Dakota keeps the same three people when
// the 120th Congress begins, and has one House seat, so its delegation is
// exactly these three.
export const EXAMPLE_MEMBERS = [
  { id: 'H001061', name: 'John Hoeven', office: 'Senator', state: 'ND', party: 'Republican' },
  { id: 'C001096', name: 'Kevin Cramer', office: 'Senator', state: 'ND', party: 'Republican' },
  { id: 'F000482', name: 'Julie Fedorchak', office: 'Representative', state: 'ND', party: 'Republican' },
]

const SAY = { Yea: 'Yes', Nay: 'No' }
const shortDate = (value) => {
  const d = new Date(value)
  return value && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : ''
}

// Newest first. The record is dated by day, and a chamber votes many times in
// one, so the roll call number decides within a day.
const newestFirst = (record) => [...(record?.recentVotes || [])].sort((a, b) =>
  String(b.voted_at || '').localeCompare(String(a.voted_at || '')) || (b.roll || 0) - (a.roll || 0))

// The latest votes with a bill people can recognise, one line per bill.
export function phoneVotes(record) {
  const seen = new Set()
  return newestFirst(record).filter((v) => {
    if (!v.bill?.title || seen.has(v.bill.label)) return false
    seen.add(v.bill.label)
    return true
  }).slice(0, 3)
}

const lastName = (member) => member.name.split(' ').pop()

function Photo({ member }) {
  return <img src={congressImageUrl(member.id)} width="450" height="550" alt="" loading="lazy" onError={(e) => handleMemberPhotoError(e, member.id, (img) => { img.style.visibility = 'hidden' })} />
}

export default function RecordPhone() {
  const [chosen, setChosen] = useState(EXAMPLE_MEMBERS[0])
  const [records, setRecords] = useState({}) // id -> record, or null when it could not be read
  const asked = useRef(new Set())

  useEffect(() => {
    const { id } = chosen
    if (asked.current.has(id)) return
    asked.current.add(id)
    getMemberRecord(id).catch(() => null).then((r) => setRecords((all) => ({ ...all, [id]: r || null })))
  }, [chosen])

  const record = records[chosen.id]
  const votes = phoneVotes(record)
  const latest = newestFirst(record).find((v) => v.path)
  const stats = record?.stats
  return (
    <div className="record-row">
      <div className="record-pick">
        <div className="record-people" role="group" aria-label="Choose a member of Congress">
          {EXAMPLE_MEMBERS.map((m) => (
            <button key={m.id} type="button" className="record-person" aria-pressed={m.id === chosen.id} onClick={() => setChosen(m)}>
              <Photo member={m} />
              <span><b>{m.name}</b>{m.office}, {toStateName(m.state)}</span>
            </button>
          ))}
        </div>
        <div className="record-links">
          <Link className="btn-outline" to="/members">All members of Congress</Link>
          <Link className="btn-text" to={recordPath(chosen.id, chosen.name)}>{lastName(chosen)}’s record in 60 seconds</Link>
          {latest && <Link className="btn-text" to={`${latest.path}#tell-your-rep`}>Write about the latest vote</Link>}
        </div>
      </div>
      <div className="phone">
        <div className="phone-screen">
          <div className="phone-island" />
          <div className="phone-status" aria-hidden="true">
            <span>9:41</span>
            <svg viewBox="0 0 78 13"><rect x="0" y="8" width="3" height="5" rx="1" /><rect x="5" y="5.5" width="3" height="7.5" rx="1" /><rect x="10" y="3" width="3" height="10" rx="1" /><rect x="15" y="0" width="3" height="13" rx="1" /><path d="M33.5 2.6c2.4 0 4.6.9 6.2 2.5l1.2-1.2A10.6 10.6 0 0 0 33.5 1c-2.9 0-5.5 1.1-7.4 2.9l1.2 1.2a8.9 8.9 0 0 1 6.2-2.5zm0 3.9c1.3 0 2.5.5 3.4 1.4l1.2-1.2a6.7 6.7 0 0 0-9.2 0l1.2 1.2c.9-.9 2.1-1.4 3.4-1.4zm0 3.7c-.7 0-1.3.3-1.7.7l1.7 1.8 1.7-1.8c-.4-.4-1-.7-1.7-.7z" /><path fillRule="evenodd" d="M53 0h17a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H53a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4zm0 1.2A2.8 2.8 0 0 0 50.2 4v5a2.8 2.8 0 0 0 2.8 2.8h17A2.8 2.8 0 0 0 72.8 9V4A2.8 2.8 0 0 0 70 1.2z" opacity=".5" /><rect x="51.5" y="2.5" width="20" height="8" rx="1.8" /><path d="M75.3 4.4v4.2a2.3 2.3 0 0 0 0-4.2z" opacity=".5" /></svg>
          </div>
          <div className="phone-app" key={chosen.id} aria-live="polite">
            <div className="phone-head">
              <Photo member={chosen} />
              <div><p className="phone-name">{chosen.name}</p><p>{chosen.office}<br />{toStateName(chosen.state)}<br />{chosen.party}</p></div>
            </div>
            {stats?.total > 0 && <p className="phone-stats">Voted on {stats.cast} of {stats.total} roll calls, missed {stats.notVoting}</p>}
            <p className="phone-title">Latest votes on bills</p>
            {record === null || (record && !votes.length) ? (
              <p className="phone-empty">{record ? 'No recent votes on a named bill.' : 'The latest votes could not be loaded right now.'}</p>
            ) : (
              <ul className="phone-votes">
                {(record ? votes : [0, 1, 2]).map((v) => (record ? (
                  <li key={v.roll_call_id}>
                    <Link to={v.path}>{v.bill.title}</Link>
                    <strong>{SAY[v.position] || v.position}</strong>
                    <span>{[shortDate(v.voted_at), v.tally && `${v.tally.yea} yes, ${v.tally.nay} no`].filter(Boolean).join(' · ')}</span>
                  </li>
                ) : <li key={v} className="phone-skeleton" aria-hidden="true"><i /><i /></li>))}
              </ul>
            )}
            <div className="phone-end"><Link className="btn-primary" to={memberPath(chosen.id, chosen.name)}>See every vote</Link></div>
          </div>
          <div className="phone-bar" />
        </div>
      </div>
    </div>
  )
}
