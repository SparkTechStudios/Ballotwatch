import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import SEO from './SEO'
import { getMembersIndex, membersFromPrerender, groupMembers } from '../services/membersIndex'
import { MEMBER_GROUPS, MEMBERS_H1, membersIndexDescription, membersIndexTitle, memberSeat } from '../../shared/membersIndex.js'
import { memberPath } from '../../shared/memberSlug.js'
import { ordinalCongress, partyLetter } from '../../shared/memberRecord.js'
import { useBeforePrint } from '../utils/useBeforePrint'
import { congressThumbUrl, handleMemberPhotoError } from '../utils/memberImage'
import { toStateName } from '../utils/states'
import '../styles/InfoPage.css'
import '../styles/MembersIndex.css'

// A first look at each group; one button opens the rest. The server-rendered
// page lists everybody, for readers and crawlers without JavaScript.
const FIRST = 24

// The server-rendered page embeds its list; the first render needs no fetch.
function readEmbedded() {
  try {
    const el = typeof document !== 'undefined' ? document.getElementById('__bw_page') : null
    if (!el) return null
    return membersFromPrerender(JSON.parse(el.textContent || 'null'))
  } catch {
    return null
  }
}

export default function MembersIndex() {
  const [data, setData] = useState(() => readEmbedded() ?? undefined)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState({}) // group key -> every member shown
  useBeforePrint(() => setOpen(Object.fromEntries(MEMBER_GROUPS.map(([key]) => [key, true]))))

  useEffect(() => {
    if (data) return undefined
    let cancelled = false
    getMembersIndex()
      .then((d) => { if (!cancelled) setData(d) })
      .catch((err) => {
        console.error('[MembersIndex] load failed:', err)
        if (!cancelled) setFailed(true)
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const congress = data?.congress
  const groups = useMemo(() => (data ? groupMembers(data.members) : null), [data])

  return (
    <div className="bw info-page ip-wide members-index">
      <SEO title={membersIndexTitle(congress)} description={membersIndexDescription(congress)} path="/members" />
      <section className="ip-hero sky">
        <div className="ip-inner">
          <h1 className="ip-title">{MEMBERS_H1}</h1>
          <p className="ip-lede">
            {data
              ? `${data.total} members with a recorded vote in the ${ordinalCongress(congress)} Congress. Each page lists the member's votes, linked to the official roll call.`
              : failed ? 'The list could not be loaded. Try again in a moment.' : 'Loading the list of members.'}
          </p>
          {data?.note && <p className="ip-lede">{data.note}</p>}
        </div>
      </section>
      {groups && MEMBER_GROUPS.filter(([key]) => groups[key]?.length).map(([key, label]) => (
        <section key={key}>
          <div className="ip-inner">
            <h2>{label}</h2>
            <p className="mi-count">{groups[key].length} members</p>
            <ul className="mi-list">
              {groups[key].slice(0, open[key] ? undefined : FIRST).map((m) => (
                <li key={m.id}>
                  <img className="mi-face" src={congressThumbUrl(m.id)} width="56" height="56" alt="" loading="lazy"
                    onError={(e) => handleMemberPhotoError(e, m.id, (img) => { img.style.visibility = 'hidden' })} />
                  <Link to={memberPath(m.id, m.name)}>{m.name}</Link>{' '}
                  <span className="mi-meta">{partyLetter(m.party)} · {toStateName(m.state) || m.state} · {memberSeat(m)}</span>
                </li>
              ))}
            </ul>
            {!open[key] && groups[key].length > FIRST && (
              <p className="mi-more"><button type="button" className="btn-outline" onClick={() => setOpen((o) => ({ ...o, [key]: true }))}>Show all {groups[key].length}</button></p>
            )}
          </div>
        </section>
      ))}
    </div>
  )
}
