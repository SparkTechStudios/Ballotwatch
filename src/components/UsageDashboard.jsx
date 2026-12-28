import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { sharePhrase } from '../../shared/percent.js'
import '../styles/UsageDashboard.css'

const PAGE = 1000
const MOST = 10_000
const number = (n) => n.toLocaleString('en-US')
const requests = (n) => `request${n === 1 ? '' : 's'}`
const PERIODS = { week: 'in the last 7 days', month: 'this month' }

// The first moment of the period, in the reader's time zone: today and the six
// days before it, or the first of the month.
const startOf = (period, now) => (period === 'week'
  ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
  : new Date(now.getFullYear(), now.getMonth(), 1))

// The limit is for each key, and its month begins at midnight UTC (api/_lib/auth.js).
const usedThisMonth = ({ monthly_count: count, last_reset_at: since }, now = new Date()) =>
  since && new Date(since) >= new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)) ? count || 0 : 0

/** What a key is called. Keys without a name of their own are all "Default", so a name that is there twice goes with the start of its key. */
const nameOf = (key, keys) => !key.name ? `“${key.key_prefix}...”`
  : keys.some((other) => other.id !== key.id && other.name === key.name) ? `“${key.name}” (${key.key_prefix}...)` : `“${key.name}”`

/** The requests since `from` and before `until`, newest first. Supabase answers with at most 1,000 at a time, and says nothing about the rest. */
async function readUsage(keyIds, from, until) {
  const rows = []
  while (rows.length < MOST) {
    const { data, error } = await supabase
      .from('api_usage')
      .select('endpoint, created_at, status_code, response_ms')
      .in('key_id', keyIds)
      .gte('created_at', from.toISOString())
      .lt('created_at', until.toISOString())
      .order('id', { ascending: false })
      .range(rows.length, rows.length + PAGE - 1)
    if (error) throw error
    rows.push(...(data || []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

async function countUsage(keyIds, from, until) {
  const { count, error } = await supabase
    .from('api_usage')
    .select('id', { count: 'exact', head: true })
    .in('key_id', keyIds)
    .gte('created_at', from.toISOString())
    .lt('created_at', until.toISOString())
  // An answer without the count is no zero.
  if (error || !Number.isInteger(count)) throw error || new Error('The answer has no count')
  return count
}

const dayAfter = (day) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)

// Every day of the period, also those without a request.
function byDay(rows, from, until) {
  const key = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
  const counts = {}
  for (const row of rows) counts[key(new Date(row.created_at))] = (counts[key(new Date(row.created_at))] || 0) + 1
  const days = []
  for (let day = from; day <= until; day = dayAfter(day)) {
    days.push({ day, count: counts[key(day)] || 0 })
  }
  return days
}

const DAYS_NOTE = 'Days begin at midnight where you are. A key’s monthly limit goes by UTC.'

function byEndpoint(rows) {
  const counts = {}
  for (const row of rows) counts[row.endpoint] = (counts[row.endpoint] || 0) + 1
  return Object.entries(counts).map(([endpoint, count]) => ({ endpoint, count })).sort((a, b) => b.count - a.count)
}

function UsageDashboard() {
  const { user, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const [org, setOrg] = useState(null)
  // What was read last: the newest requests of one period, how many there were in it, and the keys.
  const [usage, setUsage] = useState({ rows: [], total: 0, days: [], keys: [] })
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [period, setPeriod] = useState('month') // 'week' or 'month'

  useEffect(() => {
    // Wait for the session before deciding: a signed-in reader opening this
    // URL directly is not signed out, the session just has not loaded yet.
    if (authLoading) return
    if (!user) {
      navigate(`/auth?next=${encodeURIComponent('/developers/usage')}`, { replace: true })
      return
    }
    let current = true
    loadUsage(() => current)
    return () => { current = false }
  }, [user, authLoading, period])

  async function loadUsage(isCurrent) {
    setLoading(true)
    setFailed(false)
    try {
      const { data: existingOrg, error: orgError } = await supabase
        .from('organizations')
        .select('*')
        .eq('owner_id', user.id)
        .maybeSingle()
      if (orgError) throw orgError
      if (!isCurrent()) return
      setOrg(existingOrg || null)
      if (!existingOrg) {
        setUsage({ rows: [], total: 0, days: [], keys: [] })
        return
      }

      const { data: keys, error: keysError } = await supabase
        .from('api_keys')
        .select('id, name, key_prefix, monthly_count, last_reset_at, active')
        .eq('org_id', existingOrg.id)
      if (keysError) throw keysError
      if (!keys?.length) {
        if (isCurrent()) setUsage({ rows: [], total: 0, days: [], keys: [] })
        return
      }

      const keyIds = keys.map((k) => k.id)
      const now = new Date()
      const from = startOf(period, now)
      const [rows, counted] = await Promise.all([readUsage(keyIds, from, now), countUsage(keyIds, from, now)])
      // One can be stored between the two answers.
      const total = Math.max(counted, rows.length)
      // With more requests than were read, each day is counted by itself.
      const days = byDay(rows, from, now)
      if (rows.length < total) await Promise.all(days.map(async (each) => { each.count = await countUsage(keyIds, each.day, new Date(Math.min(now, dayAfter(each.day)))) }))
      if (isCurrent()) setUsage({ rows, total, days, keys })
    } catch (err) {
      console.error('[UsageDashboard] Usage could not be read:', err.message)
      if (isCurrent()) setFailed(true)
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }

  if (!user) return null

  const { rows, total, days, keys } = usage
  // Beyond 10,000 the rest of the page is about the newest ones, and says so.
  const isPart = rows.length < total
  const over = isPart ? `of the newest ${number(rows.length)} ${requests(rows.length)}` : PERIODS[period]
  const errors = rows.filter((r) => r.status_code >= 400).length
  const average = rows.length > 0 ? Math.round(rows.reduce((sum, r) => sum + (r.response_ms || 0), 0) / rows.length) : null
  const most = Math.max(1, ...days.map((d) => d.count))
  const endpoints = byEndpoint(rows)
  const limited = org?.monthly_limit > 0 ? keys.filter((key) => key.active !== false) : []
  // The numbers of a month stand over its columns only while they are short.
  const asRows = period === 'month' && most >= 100

  return (
    <div className="usage-page">
      <div className="usage-header">
        <div>
          <h1>API Usage</h1>
          <p className="usage-subtitle">
            {org?.plan ? `${org.plan.charAt(0).toUpperCase()}${org.plan.slice(1)} plan` : loading || failed ? '\u00a0' : 'No plan'}{org?.monthly_limit > 0 && `, up to ${number(org.monthly_limit)} requests a month for each key`}
          </p>
        </div>
        <div className="usage-actions">
          <select value={period} onChange={e => setPeriod(e.target.value)} className="usage-period-select field" aria-label="Period">
            <option value="week">Last 7 days</option>
            <option value="month">This month</option>
          </select>
          <button className="btn-secondary" onClick={() => navigate('/developers/keys')}>
            Manage keys
          </button>
        </div>
      </div>

      {loading ? (
        <div className="usage-loading">Loading usage data...</div>
      ) : failed ? (
        <p className="usage-loading" role="alert">Your usage could not be read just now. Reload the page in a moment.</p>
      ) : (
        <>
          <p className="usage-lead" style={{ '--chars': number(total).length }}><strong>{number(total)}</strong> {requests(total)} {PERIODS[period]}</p>

          {(rows.length > 0 || limited.length > 0) && (
            <dl className="usage-stats">
              {limited.map((key) => {
                const used = usedThisMonth(key)
                return (
                  <div key={key.id}>
                    <dt>of the {number(org.monthly_limit)} requests a month{keys.length > 1 ? ` for ${nameOf(key, keys)}` : ''} used, {number(used)} since the month began (UTC)</dt>
                    <dd>{sharePhrase(used, org.monthly_limit)}</dd>
                  </div>
                )
              })}
              {rows.length > 0 && (
                <div>
                  <dt>{errors === 1 ? 'request' : 'requests'} answered with an error, {isPart ? over : `${sharePhrase(errors, rows.length)} of them`}</dt>
                  <dd>{number(errors)}</dd>
                </div>
              )}
              {rows.length > 0 && (
                <div>
                  <dt>for an answer on average{isPart ? `, ${over}` : ''}</dt>
                  <dd>{number(average)} ms</dd>
                </div>
              )}
            </dl>
          )}

          {rows.length === 0 && limited.length > 0 && <p className="usage-note">{DAYS_NOTE}</p>}

          {rows.length > 0 && (
            <div className="usage-chart-section">
              <h2>Requests Per Day In {period === 'week' ? 'The Last 7 Days' : days[0].day.toLocaleDateString('en-US', { month: 'long' })}</h2>
              {/* A column for each day, on a phone a row. The month is in the title, so a column only has its number. */}
              <p className="usage-note">{DAYS_NOTE}</p>
              <ol className={`usage-bar-chart${asRows ? ' is-rows' : ''}`} style={{ '--digits': number(most).length }}>
                {days.map(({ day, count }) => (
                  <li key={day.getTime()} className="usage-bar-item">
                    <span className="usage-bar-label">
                      <span className={period === 'week' || asRows ? undefined : 'usage-bar-month'}>{day.toLocaleDateString('en-US', period === 'week' ? { weekday: 'short' } : { month: 'short' })} </span>
                      {day.getDate()}
                    </span>
                    <span className="usage-bar-track" aria-hidden="true">{count > 0 && <span className="usage-bar-fill" style={{ '--part': `${(count / most) * 100}%` }} />}</span>
                    <span className="usage-bar-count">{number(count)}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {endpoints.length > 0 && (
            <div className="usage-chart-section">
              <h2>What Was Asked For{isPart ? `, ${number(rows.length)} Newest Requests` : ''}</h2>
              <ul className="usage-endpoint-list">
                {endpoints.map((ep) => (
                  <li key={ep.endpoint} className="usage-endpoint-row">
                    <code>{ep.endpoint}</code>
                    <span className="usage-endpoint-count">{number(ep.count)} {requests(ep.count)}, {sharePhrase(ep.count, rows.length)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {total === 0 && (
            <div className="usage-empty">
              <h2>No API Requests {period === 'week' ? 'In The Last 7 Days' : 'This Month'}</h2>
              <button className="btn-primary" onClick={() => navigate('/developers/docs')}>
                Read the docs
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default UsageDashboard
