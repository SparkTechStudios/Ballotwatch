import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import RecordLink from './RecordLink'
import { memberPath } from '../../shared/memberSlug.js'
import SEO from './SEO'
import { getAllCurrentMembers } from '../services/congress'
import { listNote } from '../services/memberList'
import { resolveMemberImageUrl, handleMemberPhotoError } from '../utils/memberImage'
import { filterMembersByName } from '../utils/searchFilter'
import { getLeadershipTitle, hasLeadership, isLeadership } from '../data/leadership'
import { toStateAbbr, toStateName } from '../utils/states'
import { useTermStarted } from '../utils/useTermStarted'
import { getRosterComposition, isNonVotingDelegate } from '../utils/congressRoster'
import '../styles/AllPoliticians.css'
import Term from './Term'

const HOUSE_SEATS = 435
const SENATE_SEATS = 100
const PAGE_SIZE = 24

function partyLetter(party) {
  const p = String(party || '').toLowerCase()
  if (p.startsWith('d')) return 'D'
  if (p.startsWith('r')) return 'R'
  if (p.startsWith('i')) return 'I'
  return party ? String(party).charAt(0).toUpperCase() : '?'
}

// Congress.gov returns names as "Last, First [Suffix]"; flip to reading order.
function displayName(member) {
  const raw = member.name || `${member.firstName || ''} ${member.lastName || ''}`.trim()
  if (raw.includes(',')) {
    const [last, rest] = raw.split(',')
    return `${rest.trim()} ${last.trim()}`.trim()
  }
  return raw
}

function initialsOf(name) {
  const parts = name.split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function locationOf(member) {
  if (member.chamber === 'senate') return toStateName(member.state)
  const abbr = toStateAbbr(member.state)
  return member.district ? `${abbr}-${member.district}` : abbr
}

// One composition bar (House or Senate). Segments are derived from the members
// actually loaded; vacant seats are inferred from the chamber's fixed size.
function CompositionBlock({ name, term, total, majority, counts, note }) {
  const segs = [
    { cls: 'r', label: 'Republican', n: counts.R },
    { cls: 'd', label: 'Democrat', n: counts.D },
    { cls: 'i', label: 'Independent', n: counts.I },
    { cls: 'v', label: 'Vacant', n: counts.vacant },
  ].filter((s) => s.n > 0)

  return (
    <div className="comp-block">
      <div className="comp-head">
        <span className="ch-name">{term ? <Term id={term}>{name}</Term> : name}</span>
        <span className="ch-total">{total} voting seats · {majority} needed for a <Term id="majorityVote">majority</Term></span>
      </div>
      <div className="comp-legend">
        {segs.map((s) => (
          <span key={s.cls}><b>{s.n}</b> <i className={`lg-${s.cls}`}></i>{s.label}</span>
        ))}
      </div>
      <div className="comp-bar">
        {segs.map((s) => (
          <div key={s.cls} className={`comp-seg ${s.cls}`} style={{ flex: s.n }} title={`${s.label}: ${s.n}`} />
        ))}
      </div>
      {note && <p className="comp-note">{note}</p>}
    </div>
  )
}

// The whole card opens the member page through a stretched link on the name
// (a real <a>, so it can be opened in a new tab), which leaves room for the
// separate "record in 60 seconds" link on top of it. A <button> card could not
// hold a second link.
function MemberCard({ member }) {
  const [imgFailed, setImgFailed] = useState(false)
  const name = displayName(member)
  const letter = partyLetter(member.party || member.partyName)
  const bioguideId = member.bioguideId || member.bioguide_id
  const imageUrl = !imgFailed ? (member.imageUrl || resolveMemberImageUrl(bioguideId)) : null
  const role = member.chamber === 'senate'
    ? 'Senator'
    : toStateAbbr(member.state) === 'PR'
      ? 'Resident Commissioner'
      : isNonVotingDelegate(member)
        ? 'Delegate'
        : 'Representative'
  const leaderTitle = getLeadershipTitle(bioguideId)

  return (
    <article className={`member-card ${letter.toLowerCase()}`}>
      <div className="mc-photo">
        {imageUrl && <img src={imageUrl} alt="" onError={(e) => handleMemberPhotoError(e, bioguideId, () => setImgFailed(true))} />}
        <div className="mc-monogram">{initialsOf(name)}</div>
      </div>
      <div className="mc-body">
        <div className="mc-role">{role}</div>
        <div className="mc-name">
          {bioguideId ? <Link className="mc-link" to={memberPath(bioguideId, name)}>{name}</Link> : name}
        </div>
        {leaderTitle && <div className="mc-leader">{leaderTitle}</div>}
        <div className="mc-foot">
          <span className="mc-loc">{locationOf(member)}</span>
          <span className={`ptag ${letter.toLowerCase()}`}>{letter}</span>
        </div>
        <RecordLink bioguideId={bioguideId} name={name} className="mc-record" />
      </div>
    </article>
  )
}

function AllPoliticians() {
  const [allMembers, setAllMembers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [chamberFilter, setChamberFilter] = useState('all')
  const [partyFilter, setPartyFilter] = useState('all')
  const [stateFilter, setStateFilter] = useState('all')
  const [chip, setChip] = useState('all') // all | leadership | house | senate
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const termStarted = useTermStarted() // members and leaders change with the Congress, also on a page left open

  useEffect(() => {
    const fetchMembers = async () => {
      try {
        setLoading(true)
        await getAllCurrentMembers((batchMembers, done) => {
          setAllMembers(batchMembers)
          if (done) setLoading(false)
        })
      } catch (err) {
        console.error('[AllPoliticians] Error loading politicians:', err)
        let errorMessage
        if (err.response?.status === 401 || err.response?.status === 403) {
          errorMessage = 'Congress.gov API key is invalid or expired. Get a free key at: https://api.congress.gov/sign-up/'
        } else if (err.response?.status === 429) {
          errorMessage = 'API rate limit exceeded. Please wait a moment and try again.'
        } else if (err.response?.status >= 500) {
          errorMessage = 'Congress.gov API server error. Please try again later.'
        } else if (err.code === 'NETWORK_ERROR' || err.message?.includes('Network')) {
          errorMessage = 'Network error. Please check your internet connection.'
        } else {
          errorMessage = `Failed to load politicians: ${err.message || 'Unknown error'}`
        }
        setError(errorMessage)
      } finally {
        setLoading(false)
      }
    }
    fetchMembers()
  }, [termStarted])

  // Voting-seat composition excludes non-voting delegates while the roster
  // retains them as searchable public officials.
  const composition = useMemo(
    () => getRosterComposition(allMembers, { houseSeats: HOUSE_SEATS, senateSeats: SENATE_SEATS }),
    [allMembers]
  )

  const filteredMembers = useMemo(() => {
    let filtered = [...allMembers]
    if (searchTerm) filtered = filterMembersByName(filtered, searchTerm)
    if (chamberFilter !== 'all') filtered = filtered.filter((m) => m.chamber?.toLowerCase() === chamberFilter)
    if (partyFilter !== 'all') filtered = filtered.filter((m) => partyLetter(m.party || m.partyName) === partyFilter)
    if (stateFilter !== 'all') filtered = filtered.filter((m) => m.state === stateFilter)

    // Quick-filter chips layer on top of the select filters.
    if (chip === 'house') filtered = filtered.filter((m) => m.chamber !== 'senate')
    else if (chip === 'senate') filtered = filtered.filter((m) => m.chamber === 'senate')
    else if (chip === 'leadership') filtered = filtered.filter((m) => isLeadership(m.bioguideId || m.bioguide_id))

    filtered.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    return filtered
  }, [allMembers, searchTerm, chamberFilter, partyFilter, stateFilter, chip, termStarted])

  // Reset paging whenever the result set changes.
  useEffect(() => { setVisibleCount(PAGE_SIZE) }, [searchTerm, chamberFilter, partyFilter, stateFilter, chip])

  const uniqueStates = useMemo(
    () => [...new Set(allMembers.map((m) => m.state).filter(Boolean))].sort(),
    [allMembers]
  )

  // While a new Congress is still being filled in, a missing member is no empty seat.
  const note = listNote(allMembers)
  const visibleMembers = filteredMembers.slice(0, visibleCount)
  const hasMore = visibleCount < filteredMembers.length

  if (loading) {
    return (
      <div className="bw members-register" role="status" aria-label="Loading the current roster">
        <header className="page-masthead">
          <div className="pm-inner">
            <h1 className="pm-title">Members Of Congress</h1>
            <p className="pm-deck">Loading everyone in office.</p>
          </div>
        </header>
        <div className="members-grid" aria-hidden="true">
          {Array.from({ length: 8 }, (_, n) => <div key={n} className="mc-photo skeleton" />)}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="all-politicians-error">
        <div className="error-message">{error}</div>
        <p><Link className="btn-text" to="/members">Everyone with a recorded vote</Link></p>
      </div>
    )
  }

  const CHIPS = [
    { key: 'all', label: 'All' },
    ...(hasLeadership() ? [{ key: 'leadership', label: 'Leadership' }] : []),
    { key: 'house', label: 'House' },
    { key: 'senate', label: 'Senate' },
  ]

  return (
    <div className="bw members-register">
      <SEO
        title="Current Members and Delegates of Congress"
        description={note || `Browse the current congressional roster of ${composition.rosterTotal} members and delegates. Filter by chamber, party, and state.`}
        path="/all"
        canonicalPath="/members"
      />

      <header className="page-masthead">
        <div className="pm-inner">
          <h1 className="pm-title">Members Of Congress</h1>
          {note ? <p className="pm-deck">{note}</p> : (
            <p className="pm-deck">Everyone in the <Term id="congressNumber">current Congress</Term>: {composition.rosterTotal} members, including <Term id="delegate">delegates</Term> from D.C. and the U.S. territories, who cannot vote on final passage. The bars show the seats each <Term id="party">party</Term> holds.</p>
          )}
          <p className="pm-deck">Somebody who left? They are on the <Link to="/members">list of everyone with a recorded vote</Link>.</p>
        </div>
      </header>

      {!note && (
        <div className="composition">
          <CompositionBlock
            name="House"
            term="house"
            total={HOUSE_SEATS}
            majority={218}
            counts={composition.house}
            note={`${composition.delegates.total} non-voting delegate${composition.delegates.total === 1 ? '' : 's'} listed in roster`}
          />
          <CompositionBlock name="Senate" term="senate" total={SENATE_SEATS} majority={51} counts={composition.senate} />
        </div>
      )}

      <div className="search-shell">
        <div className="ss-inner">
          <label className="search-field">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
            <input
              type="text"
              aria-label="Search members by name"
              placeholder="Search members by name"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </label>
          <select className="filter-pill field" aria-label="Chamber" value={chamberFilter} onChange={(e) => setChamberFilter(e.target.value)}>
            <option value="all">All chambers</option>
            <option value="house">House of Representatives</option>
            <option value="senate">Senate</option>
          </select>
          <select className="filter-pill field" aria-label="Party" value={partyFilter} onChange={(e) => setPartyFilter(e.target.value)}>
            <option value="all">All parties</option>
            <option value="D">Democrat</option>
            <option value="R">Republican</option>
            <option value="I">Independent</option>
          </select>
          <select className="filter-pill field" aria-label="State" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="all">All states</option>
            {uniqueStates.map((state) => (
              <option key={state} value={state}>{state}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="members-toolbar">
        <div className="mt-bar">
          <div className="mt-count">Showing <b>{visibleMembers.length}</b> of <b>{filteredMembers.length}</b> members and delegates, sorted by surname</div>
          <div className="mt-chips">
            {CHIPS.map((c) => (
              <button key={c.key} type="button" className={`mt-chip btn-toggle ${chip === c.key ? 'active' : ''}`} aria-pressed={chip === c.key} onClick={() => setChip(c.key)}>{c.label}</button>
            ))}
          </div>
        </div>
      </div>

      {visibleMembers.length > 0 ? (
        <>
          <main className="members-grid">
            {visibleMembers.map((member) => (
              <MemberCard key={member.bioguideId || member.id} member={member} />
            ))}
          </main>
          {hasMore && (
            <div className="members-foot">
              <button type="button" className="btn-outline" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}>Load more members</button>
            </div>
          )}
        </>
      ) : (
        <div className="members-empty">
          <p>No members match these filters.</p>
          <button
            type="button"
            className="btn-outline"
            onClick={() => { setSearchTerm(''); setChamberFilter('all'); setPartyFilter('all'); setStateFilter('all'); setChip('all') }}
          >
            Clear filters
          </button>
        </div>
      )}

    </div>
  )
}

export default AllPoliticians
