import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import SEO from './SEO'
import { searchBills, getTrendingBills } from '../services/congress'
import { getLatestBillCongress, searchBillsInDb } from '../services/billsDb'
import { getBillDisplayTitle, formatBillId } from '../utils/billTitle'
import {
  BILL_ARCHIVE_START_DATE,
  BILL_CONGRESS_MIN,
  getCurrentCongress,
  formatCongressLabel,
} from '../utils/congressUtil'
import SponsorFilterPill from './SponsorFilterPill'
import { InfoDot } from './Term'
import { isAboutItsRule } from '../../shared/legislativeStage'
import { recordDate } from '../utils/recordDate.js'
import '../styles/BillsPage.css'

// Feature flag (per outside-voice D16). Off by default; flip
// VITE_BILLS_SHOW_SPONSOR_FILTER=true in Vercel to enable.
const SHOW_SPONSOR_FILTER = import.meta.env.VITE_BILLS_SHOW_SPONSOR_FILTER === 'true'

// After the live Congress.gov list fails, how long to read the database copy
// before trying the live list again.
const LIVE_RETRY_COOLDOWN_MS = 60_000
function formatCongressFilterLabel(value) {
  if (value === 'all') return 'All Congresses Since 2001'
  return formatCongressLabel(Number(value))
}

// Fire-and-forget engagement counter. Failures silently ignored; the user
// must never wait on telemetry.
function bumpMetric(name) {
  try {
    fetch('/api/metrics/inc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ metric_name: name }),
      keepalive: true,
    }).catch(() => {})
  } catch (_) {
    /* no-op */
  }
}

// ---- status / chamber derivation (shared by the facet sidebar and bill rows)
// The database copy has no latest-action text, only the stage the nightly import
// worked out from it (shared/legislativeStage.ts).
const STATUS_BY_STAGE = {
  enacted: { key: 'law', label: 'Became law', cls: 'st-law' },
  passed_both: { key: 'both', label: 'Passed House and Senate', cls: 'st-both' },
  passed_one: { key: 'passed', label: 'Passed one chamber', cls: 'st-passed' },
  // Somebody asked to take it up, and most of the time the Senate said no. That is no vote on the bill.
  floor: { key: 'progress', label: 'In progress', cls: 'st-progress' },
  committee: { key: 'committee', label: 'In committee', cls: 'st-committee' },
  subcommittee: { key: 'committee', label: 'In committee', cls: 'st-committee' },
  referred: { key: 'committee', label: 'In committee', cls: 'st-committee' },
  introduced: { key: 'introduced', label: 'Introduced', cls: 'st-introduced' },
  dead: { key: 'progress', label: 'Failed or vetoed', cls: 'st-progress' },
}

function getBillStatus(bill) {
  if (!bill.latestAction?.text && STATUS_BY_STAGE[bill.legislative_stage]) {
    return STATUS_BY_STAGE[bill.legislative_stage]
  }
  const latest = bill.latestAction?.text || ''
  if (isAboutItsRule(latest)) return STATUS_BY_STAGE.floor
  const text = latest.toLowerCase()
  if (text.includes('became public law') || text.includes('signed by president')) {
    return { key: 'law', label: 'Became law', cls: 'st-law' }
  }
  if (text.includes('presented to president') || (text.includes('passed house') && text.includes('passed senate'))) {
    return { key: 'both', label: 'Passed House and Senate', cls: 'st-both' }
  }
  if (text.includes('passed house')) return { key: 'passed', label: 'Passed House', cls: 'st-passed' }
  if (text.includes('passed senate')) return { key: 'passed', label: 'Passed Senate', cls: 'st-passed' }
  if (text.includes('committee')) return { key: 'committee', label: 'In committee', cls: 'st-committee' }
  if (text.includes('introduced')) return { key: 'introduced', label: 'Introduced', cls: 'st-introduced' }
  return { key: 'progress', label: 'In progress', cls: 'st-progress' }
}

const STATUS_FACETS = [
  { key: 'law', label: 'Became law', color: 'var(--success)' },
  { key: 'both', label: 'Passed House and Senate', color: 'var(--accent)' },
  { key: 'passed', label: 'Passed one chamber', color: 'var(--info)' },
  { key: 'committee', label: 'In committee', color: 'var(--warning)' },
  { key: 'introduced', label: 'Introduced', color: 'var(--ink-3)' },
]

function billChamber(bill) {
  const t = String(bill.type || '').toLowerCase()
  if (t.startsWith('h')) return 'house'
  if (t.startsWith('s')) return 'senate'
  const origin = String(bill.originChamber || '').toLowerCase()
  if (origin.includes('house')) return 'house'
  if (origin.includes('senate')) return 'senate'
  return 'unknown'
}

// The live list moves while its parts are read, so a bill can come twice.
const billKey = (bill) => `${bill.congress}-${String(bill.type).toLowerCase()}-${bill.number}`
const onlyOnce = (bills) => {
  const seen = new Set()
  return bills.filter((bill) => !seen.has(billKey(bill)) && seen.add(billKey(bill)))
}

function BillsPage() {
  const navigate = useNavigate()
  const [bills, setBills] = useState([])
  const [found, setFound] = useState(null) // the words searched for, while the loaded bills are the answer to a search
  const [trendingBills, setTrendingBills] = useState([])
  const [loading, setLoading] = useState(true)
  const [searching, setSearching] = useState(false)
  const [searchTry, setSearchTry] = useState(0) // "Try again" after a search that failed
  const [error, setError] = useState(null)
  const [searchTerm, setSearchTerm] = useState('')
  const [defaultCongress, setDefaultCongress] = useState(null)
  const [chosenCongress, setCongressFilter] = useState(null)
  const congressFilter = chosenCongress ?? defaultCongress
  const maxCongress = getCurrentCongress()
  const congressOptions = Array.from(
    { length: maxCongress - BILL_CONGRESS_MIN + 1 },
    (_, i) => maxCongress - i
  )
  const [billTypeFilter, setBillTypeFilter] = useState('all')
  const [sponsorFilter, setSponsorFilter] = useState(null)
  const [cosponsorFilter, setCosponsorFilter] = useState(null)
  const [offset, setOffset] = useState(0)
  const [hasMore, setHasMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [moreFailed, setMoreFailed] = useState(false)
  // The list on the screen comes from the database copy, so "Load more" pages
  // through the same source.
  const [listFromDb, setListFromDb] = useState(false)
  // When the live list last failed. Filter changes inside the cooldown go
  // straight to the database instead of waiting out another upstream timeout.
  const liveFailedAt = useRef(0)
  // Counts the lists asked for. An answer that comes after the reader has asked
  // for another list is dropped.
  const listAsked = useRef(0)

  // Client-side facets over the loaded result set.
  const [statusFacet, setStatusFacet] = useState('all')   // 'all' | status key
  const [policyFacet, setPolicyFacet] = useState(null)    // policy-area name | null
  const [chamberFacet, setChamberFacet] = useState(null)  // 'house' | 'senate' | null
  const [sortKey, setSortKey] = useState('latest')

  const isSearching =
    searchTerm.trim().length >= 2 ||
    sponsorFilter != null ||
    cosponsorFilter != null
  const selectedCongress = congressFilter && congressFilter !== 'all' ? Number(congressFilter) : null
  const usesArchiveBrowse =
    !isSearching &&
    (congressFilter === 'all' || (selectedCongress != null && selectedCongress < maxCongress))

  useEffect(() => {
    let cancelled = false
    getLatestBillCongress().then((congress) => {
      if (!cancelled) setDefaultCongress(String(congress))
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    getTrendingBills().then(setTrendingBills).catch(() => {})
  }, [])

  const LIMIT = 20
  // Congress.gov sorts its list by when it last touched a bill's page, not by
  // when something happened to the bill: on December 25, 2026 the newest action
  // stood 324th. So this many are read before "Latest action" puts them in order.
  const LIVE_LIMIT = 500

  useEffect(() => {
    if (!congressFilter || isSearching) return
    fetchBills(true)
  }, [congressFilter, billTypeFilter, isSearching])

  useEffect(() => {
    if (!congressFilter || !isSearching) return
    const term = searchTerm.trim()
    const asked = ++listAsked.current
    const current = () => asked === listAsked.current

    setSearching(true)
    setLoadingMore(false)
    setMoreFailed(false)
    const handle = setTimeout(async () => {
      try {
        const results = await searchBillsInDb({
          query: term,
          congress: congressFilter !== 'all' ? parseInt(congressFilter) : null,
          introducedFrom: congressFilter === 'all' ? BILL_ARCHIVE_START_DATE : null,
          billType: billTypeFilter !== 'all' ? billTypeFilter : null,
          sponsorBioguideId: sponsorFilter?.bioguideId || null,
          cosponsorBioguideId: cosponsorFilter?.bioguideId || null,
          limit: 100,
        })
        if (!current()) return
        setBills(results)
        setFound(term)
        setHasMore(false)
        setOffset(results.length)
        setError(null)
      } catch (err) {
        if (!current()) return
        console.error('[BillsPage] Search failed:', err)
        setError(`Search failed: ${err.message || 'Unknown error'}`)
      } finally {
        if (current()) setSearching(false)
      }
    }, 300)
    return () => clearTimeout(handle)
  }, [searchTerm, congressFilter, billTypeFilter, sponsorFilter, cosponsorFilter, isSearching, searchTry])

  // A new list, or the next part of the one on the screen.
  const fetchBills = async (reset = false) => {
    const asked = reset ? ++listAsked.current : listAsked.current
    const current = () => asked === listAsked.current
    try {
      if (reset) {
        setLoading(true)
        setSearching(false)
        setLoadingMore(false)
        setOffset(0)
      } else {
        setLoadingMore(true)
      }
      setMoreFailed(false)

      const currentOffset = reset ? 0 : offset

      const browseDb = () => searchBillsInDb({
        congress: selectedCongress,
        introducedFrom: congressFilter === 'all' ? BILL_ARCHIVE_START_DATE : null,
        billType: billTypeFilter !== 'all' ? billTypeFilter : null,
        limit: LIMIT,
        offset: currentOffset,
      })

      let newBills
      let wanted = LIMIT
      let useDb = true
      const liveCoolingDown = Date.now() - liveFailedAt.current < LIVE_RETRY_COOLDOWN_MS
      if (usesArchiveBrowse || (!reset && listFromDb) || (reset && liveCoolingDown)) {
        newBills = await browseDb()
      } else {
        try {
          newBills = (await searchBills({
            congress: selectedCongress,
            billType: billTypeFilter !== 'all' ? billTypeFilter : null,
            limit: LIVE_LIMIT,
            offset: currentOffset,
          })).bills || []
          wanted = LIVE_LIMIT
        } catch (liveErr) {
          if (!current()) return
          liveFailedAt.current = Date.now()
          // The database copy is in another order, so it cannot go on where
          // the live list stopped: bills would be missing or stand there twice.
          if (!reset) {
            console.warn('[BillsPage] Congress.gov bill list failed:', liveErr.response?.status || liveErr.message)
            setMoreFailed(true)
            return
          }
          // Congress.gov is slow or down (the proxy answers 504 after its
          // upstream timeout). The ETL keeps the current Congress in the
          // database too, so show that copy instead of an error.
          console.warn('[BillsPage] Congress.gov bill list failed; using the database copy:', liveErr.response?.status || liveErr.message)
        }
        // A successful but empty list can briefly lag the ETL copy.
        useDb = !newBills || (reset && newBills.length === 0)
        if (useDb) {
          newBills = await browseDb()
          wanted = LIMIT
        }
      }
      if (!current()) return

      setListFromDb(useDb)
      if (reset) {
        setBills(onlyOnce(newBills))
        setFound(null)
        setShown(LIMIT)
      } else {
        setBills((prev) => onlyOnce([...prev, ...newBills]))
      }

      setHasMore(newBills.length === wanted)
      setOffset(currentOffset + newBills.length)
      setError(null)
    } catch (err) {
      if (!current()) return
      console.error('[BillsPage] Error loading bills:', err)
      let errorMessage
      if (err.response?.status === 401 || err.response?.status === 403) {
        errorMessage = 'API key not configured or invalid. Please check the .env file.'
      } else if (err.response?.status === 429) {
        errorMessage = 'API rate limit reached. Please wait and try again.'
      } else {
        errorMessage = `Failed to load bills: ${err.message || 'Unknown error'}`
      }
      setError(errorMessage)
    } finally {
      if (current()) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }

  // Facet counts derived from the loaded bills.
  const facetData = useMemo(() => {
    const status = {}
    const policy = {}
    const chamber = { house: 0, senate: 0 }
    for (const b of bills) {
      const s = getBillStatus(b).key
      status[s] = (status[s] || 0) + 1
      const p = b.policyArea?.name
      if (p) policy[p] = (policy[p] || 0) + 1
      const c = billChamber(b)
      if (c === 'house' || c === 'senate') chamber[c] += 1
    }
    const topPolicies = Object.entries(policy)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([name, count]) => ({ name, count }))
    // A chosen topic stays in the list, so that it can be taken off again.
    if (policyFacet && !topPolicies.some((p) => p.name === policyFacet)) {
      topPolicies.push({ name: policyFacet, count: policy[policyFacet] || 0 })
    }
    return { status, policy: topPolicies, chamber }
  }, [bills, policyFacet])

  // Bills from the database copy have no latest action. They can only be put
  // in order by the day they were introduced, and the menu says so.
  const hasActionDates = !bills.length || bills.some((b) => b.latestAction?.actionDate)
  const sort = sortKey === 'latest' && !hasActionDates ? 'introduced' : sortKey

  // Apply the client-side facets + sort to the loaded bills.
  const displayedBills = useMemo(() => {
    let list = bills
    if (statusFacet !== 'all') list = list.filter((b) => getBillStatus(b).key === statusFacet)
    if (policyFacet) list = list.filter((b) => b.policyArea?.name === policyFacet)
    if (chamberFacet) list = list.filter((b) => billChamber(b) === chamberFacet)

    const sorted = [...list]
    if (sort === 'latest') {
      sorted.sort((a, b) => new Date(b.latestAction?.actionDate || 0) - new Date(a.latestAction?.actionDate || 0))
    } else if (sort === 'cosponsors') {
      sorted.sort((a, b) => (b.cosponsors?.count || 0) - (a.cosponsors?.count || 0))
    } else if (sort === 'introduced') {
      sorted.sort((a, b) => new Date(b.introducedDate || 0) - new Date(a.introducedDate || 0))
    } else if (sort === 'number') {
      sorted.sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0))
    }
    // The bill whose number was searched for stands above the titles that mention it.
    return sorted.sort((a, b) => Boolean(b.exact) - Boolean(a.exact))
  }, [bills, statusFacet, policyFacet, chamberFacet, sort])

  // "Load more" shows the next rows of what was read, then reads on. With a
  // filter on the loaded bills it only shows them.
  const [shown, setShown] = useState(LIMIT)
  useEffect(() => setShown(LIMIT), [congressFilter, billTypeFilter, statusFacet, policyFacet, chamberFacet, sortKey])
  const canReadOn = hasMore && statusFacet === 'all' && !policyFacet && !chamberFacet
  const visibleBills = found !== null ? displayedBills : displayedBills.slice(0, shown)
  const handleLoadMore = async () => {
    const list = listAsked.current
    if (shown + LIMIT > displayedBills.length && canReadOn) await fetchBills(false)
    if (list === listAsked.current) setShown((n) => Math.min(n, displayedBills.length) + LIMIT)
  }

  const tryAgain = () => {
    if (!isSearching) { fetchBills(true); return }
    setError(null)
    setSearchTry((n) => n + 1)
  }

  const resetAll = () => {
    setSearchTerm('')
    setCongressFilter(null)
    setBillTypeFilter('all')
    setSponsorFilter(null)
    setCosponsorFilter(null)
    setStatusFacet('all')
    setPolicyFacet(null)
    setChamberFacet(null)
  }

  if (loading) {
    return (
      <div className="bills-page-loading">
        <div className="loading-spinner"></div>
        <p>Loading bills...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="bills-page-error">
        <div className="error-message">{error}</div>
        <button className="retry-button btn-primary" onClick={tryAgain}>Try again</button>
      </div>
    )
  }

  return (
    <div className="bw bills-desk">
      <SEO
        title="Congressional Bill Tracker"
        description={
          trendingBills.length > 0
            ? `Trending now: ${trendingBills.slice(0, 3).map((b) => b.headline).join(', ')}. Browse and search legislation from the U.S. Congress.`
            : 'Browse and search legislation from the U.S. Congress. Review source-linked explanations and follow the legislative process.'
        }
        path="/bills"
        schema={trendingBills.length > 0 ? {
          '@type': 'ItemList',
          name: 'Notable Congressional Bills',
          itemListElement: trendingBills.map((b, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            item: {
              '@type': 'Legislation',
              name: b.headline || b.title,
              description: b.whyItMatters,
              legislationIdentifier: `${b.type?.toUpperCase()} ${b.number}`,
              dateModified: b.latestAction?.actionDate,
            },
          })),
        } : undefined}
      />

      {/* ===== MASTHEAD ===== */}
      <header className="page-masthead">
        <div className="pm-inner">
          <h1 className="pm-title">The Bills Desk</h1>
          <p className="pm-deck">Every bill introduced in the U.S. House and Senate, searchable, sourced and explained in plain English. Updated daily from the official Congress.gov record.</p>
          <p className="pm-deck pm-primer">
            New to this? A bill is a proposed law<InfoDot id="bill" />. Its label says where it started:
            H.R. means the House, S. means the Senate<InfoDot id="billNumber" />. Open any bill to read what it would do.
          </p>
        </div>
      </header>

      {/* ===== SEARCH SHELL ===== */}
      <div className="search-shell">
        <div className="ss-inner">
          <label className="search-field">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
            <input
              type="text"
              aria-label="Search bills"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by title, bill number (H.R. 4821), sponsor or keyword..."
            />
          </label>
          <select className="field filter-select" aria-label="Congress" value={congressFilter} onChange={(e) => setCongressFilter(e.target.value)}>
            {congressOptions.map((congress) => (
              <option key={congress} value={String(congress)}>{formatCongressLabel(congress)}</option>
            ))}
            <option value="all">All Congresses Since 2001</option>
          </select>
          <select className="field filter-select" aria-label="Bill type" value={billTypeFilter} onChange={(e) => setBillTypeFilter(e.target.value)}>
            <option value="all">All bill types</option>
            <option value="hr">House Bills (H.R.)</option>
            <option value="s">Senate Bills (S.)</option>
            <option value="hjres">House Joint Resolutions</option>
            <option value="sjres">Senate Joint Resolutions</option>
            <option value="hres">House Resolutions (usually not laws)</option>
            <option value="sres">Senate Resolutions (usually not laws)</option>
          </select>
          {SHOW_SPONSOR_FILTER && (
            <>
              <SponsorFilterPill
                label="Sponsored by"
                selected={sponsorFilter}
                onChange={(p) => { setSponsorFilter(p); if (p) bumpMetric('sponsor_filter_used') }}
                ariaLabel="Filter by sponsor"
              />
              <SponsorFilterPill
                label="Cosponsored by"
                selected={cosponsorFilter}
                onChange={(p) => { setCosponsorFilter(p); if (p) bumpMetric('sponsor_filter_used') }}
                ariaLabel="Filter by cosponsor"
              />
            </>
          )}
        </div>
      </div>

      {/* ===== TRENDING ===== */}
      {trendingBills.length > 0 && (
        <div className="trending">
          <div className="tr-inner">
            <span className="tr-label">Trending today</span>
            <div className="tr-pills">
              {trendingBills.slice(0, 5).map((b, i) => (
                <button
                  key={`${b.congress}-${b.type}-${b.number}-${i}`}
                  className="tr-pill"
                  onClick={() => navigate(`/bill/${b.congress}/${b.type?.toLowerCase()}/${b.number}`)}
                >
                  <span className="n">{formatBillId(b)}</span>
                  <span className="t">{b.headline || getBillDisplayTitle(b)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===== LAYOUT ===== */}
      <div className="bills-layout">
        {/* SIDEBAR */}
        <aside className="refine">
          <div className="facet">
            <h3>Status<InfoDot def="How far a bill has gotten on its way to becoming law: introduced, then studied in a committee, then passed by the House or Senate, then passed by both, then law. Most bills never leave committee." label="Status" glossaryLink={false} /></h3>
            <div className="facet-list">
              <button className="facet-item btn-toggle" aria-pressed={statusFacet === 'all'} onClick={() => setStatusFacet('all')}>
                <span>All bills</span><span className="c">{bills.length.toLocaleString()}</span>
              </button>
              {STATUS_FACETS.map((s) => (
                <button
                  key={s.key}
                  className="facet-item btn-toggle"
                  aria-pressed={statusFacet === s.key}
                  onClick={() => setStatusFacet((cur) => (cur === s.key ? 'all' : s.key))}
                >
                  <span className="facet-row"><span className="facet-status-dot" style={{ background: s.color }}></span>{s.label}</span>
                  <span className="c">{(facetData.status[s.key] || 0).toLocaleString()}</span>
                </button>
              ))}
            </div>
          </div>

          {facetData.policy.length > 0 && (
            <div className="facet">
              <h3>Topic<InfoDot id="policyArea" /></h3>
              <div className="facet-list">
                {facetData.policy.map((p) => (
                  <button
                    key={p.name}
                    className="facet-item btn-toggle"
                    aria-pressed={policyFacet === p.name}
                    onClick={() => setPolicyFacet((cur) => (cur === p.name ? null : p.name))}
                  >
                    <span>{p.name}</span><span className="c">{p.count.toLocaleString()}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="facet">
            <h3>Chamber<InfoDot id="chamber" /></h3>
            <div className="facet-list">
              <button className="facet-item btn-toggle" aria-pressed={chamberFacet === 'house'} onClick={() => setChamberFacet((c) => (c === 'house' ? null : 'house'))}>
                <span>House of Representatives</span><span className="c">{facetData.chamber.house.toLocaleString()}</span>
              </button>
              <button className="facet-item btn-toggle" aria-pressed={chamberFacet === 'senate'} onClick={() => setChamberFacet((c) => (c === 'senate' ? null : 'senate'))}>
                <span>Senate</span><span className="c">{facetData.chamber.senate.toLocaleString()}</span>
              </button>
            </div>
          </div>
        </aside>

        {/* RESULTS */}
        <main className="results">
          <div className="results-bar">
            <div className="results-count">
              {/* The bills from before can be of another Congress than the one asked for. */}
              {!searching && <>Showing <b>{visibleBills.length.toLocaleString()}</b> of <b>{bills.length.toLocaleString()}</b> loaded · </>}
              <span className="results-congress">{formatCongressFilterLabel(congressFilter)}</span>
              {found && found === searchTerm.trim() && !searching && <span className="results-filter"> matching "{found}"</span>}
              {!isSearching && searchTerm.trim() && <span className="results-filter"> · type two or more characters to search</span>}
              {sponsorFilter && <span className="results-filter"> sponsored by <b>{sponsorFilter.name}</b></span>}
              {cosponsorFilter && <span className="results-filter"> cosponsored by <b>{cosponsorFilter.name}</b></span>}
              {searching && <span className="results-filter"> · searching{searchTerm && ` for "${searchTerm}"`}...</span>}
            </div>
            <label className="results-sort">
              Sort
              <select className="field" value={sort} onChange={(e) => setSortKey(e.target.value)}>
                <option value="latest" disabled={!hasActionDates}>Latest action</option>
                <option value="cosponsors">Most cosponsors</option>
                <option value="introduced">Recently introduced</option>
                <option value="number">Bill number</option>
              </select>
            </label>
          </div>

          {displayedBills.length > 0 ? (
            <>
              {/* Until the answer is here these are still the bills from before. */}
              <div className="bill-list" aria-busy={searching} inert={searching ? '' : undefined}>
                {visibleBills.map((bill, index) => (
                  <BillRow
                    key={`${bill.congress}-${bill.type}-${bill.number}-${index}`}
                    bill={bill}
                    onClick={() => navigate(`/bill/${bill.congress}/${bill.type?.toLowerCase()}/${bill.number}`)}
                  />
                ))}
              </div>

              {!isSearching && (visibleBills.length < displayedBills.length || canReadOn) && (
                <div className="load-more">
                  {moreFailed && <p role="status">Congress.gov did not answer. Try again in a moment.</p>}
                  <button onClick={handleLoadMore} disabled={loadingMore} className="btn-outline">
                    {loadingMore ? (<><span className="loading-spinner-small"></span> Loading...</>) : 'Load more bills'}
                  </button>
                </div>
              )}
            </>
          ) : !searching && (
            <div className="bills-empty">
              <p>No bills found matching your criteria</p>
              <button className="btn-outline" onClick={resetAll}>Reset filters</button>
            </div>
          )}
        </main>
      </div>

    </div>
  )
}

function partyClass(party) {
  if (!party) return ''
  const p = party.toLowerCase()
  if (p.startsWith('d')) return 'd'
  if (p.startsWith('r')) return 'r'
  return 'i'
}

function partyAbbrev(party) {
  if (!party) return ''
  const p = party.toLowerCase()
  if (p.startsWith('d')) return 'D'
  if (p.startsWith('r')) return 'R'
  return 'I'
}

function formatDate(d) {
  return recordDate(d)
}

function BillRow({ bill, onClick }) {
  const status = getBillStatus(bill)
  const sponsor = bill.sponsors?.[0] || bill.sponsor
  const sponsorParty = sponsor?.party
  const rawSponsorName = sponsor
    ? (sponsor.fullName || sponsor.name || `${sponsor.firstName || ''} ${sponsor.lastName || ''}`.trim())
    : null
  // Congress.gov names end in "[D-CO]" or "[R-OK-4]". Print that once, as the
  // coloured party tag beside the name (district kept).
  const bracket = rawSponsorName && sponsorParty
    ? rawSponsorName.match(/\s*\[([A-Z]{1,3}-[A-Z]{2}(?:-[^\]]*)?)\]\s*$/)
    : null
  const sponsorName = bracket ? rawSponsorName.slice(0, bracket.index) : rawSponsorName
  const sponsorTag = bracket ? bracket[1] : null
  const sponsorState = sponsor?.state
  const cosponsorCount = bill.cosponsors?.count

  return (
    <button type="button" className="bill-row" onClick={onClick}>
      <div className="bill-rail">
        <div className="rid">{formatBillId(bill)}</div>
        {bill.policyArea?.name && <div className="policy">{bill.policyArea.name}</div>}
      </div>
      <div className="bill-main">
        <h2 className="bill-title">{getBillDisplayTitle(bill)}</h2>
        {sponsorName && (
          <div className="bill-byline">
            Sponsored by <span className="sp">{sponsorName}</span>
            {sponsorParty && (
              <span className={`ptag ${partyClass(sponsorParty)}`}>
                {sponsorTag || `${partyAbbrev(sponsorParty)}${sponsorState ? `-${sponsorState}` : ''}`}
              </span>
            )}
            {cosponsorCount > 0 && <> · with {cosponsorCount} cosponsor{cosponsorCount !== 1 ? 's' : ''}</>}
            {bill.introducedDate && <> · introduced {formatDate(bill.introducedDate)}</>}
          </div>
        )}
        {bill.latestAction?.text && (
          <p className="bill-summary">{bill.latestAction.text}</p>
        )}
      </div>
      <div className="bill-side">
        <span className={`bill-status ${status.cls}`}>{status.label}</span>
        {bill.latestAction?.actionDate && (
          <div className="bill-lastaction">Last action {formatDate(bill.latestAction.actionDate)}</div>
        )}
      </div>
    </button>
  )
}

export default BillsPage
