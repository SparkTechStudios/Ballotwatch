import { sendLookupPilotEvent } from './lookupPilotTelemetry'

const STORAGE_KEY = 'bw-representative-pilot-v1'
const DAY = 86400000
const MATCH_TYPES = new Set(['house', 'delegate', 'senate'])
const localDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric',
})

export function easternDay(now = new Date()) {
  const parts = Object.fromEntries(localDate.formatToParts(now).map(({ type, value }) => [type, value]))
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day))
}

export function lookupPilotInvite(search) {
  const date = new URLSearchParams(search).get('joinPilot')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const start = new Date(`${date}T00:00:00Z`)
  if (start.getUTCDay() !== 1 || start.toISOString().slice(0, 10) !== date) return null
  const age = easternDay() - start.getTime()
  return age >= 0 && age < 7 * DAY ? date : null
}

function pilotWeek(date) {
  return Math.floor((easternDay() - Date.parse(`${date}T00:00:00Z`)) / (7 * DAY)) + 1
}

function readPilot() {
  try {
    const pilot = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (!pilot) return null
    const week = pilotWeek(pilot.date)
    if (week >= 1 && week <= 3) return { pilot, week }
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Private browsing may make storage unavailable.
  }
  return null
}

export function hasLookupPilot() {
  return Boolean(readPilot())
}

export function joinLookupPilot(search) {
  const date = lookupPilotInvite(search)
  if (!date) return false
  try {
    if (!readPilot()) localStorage.setItem(STORAGE_KEY, JSON.stringify({ date, weeks: {} }))
    return true
  } catch {
    return false
  }
}

export function leaveLookupPilot() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // There is no additional server-side enrollment to clear.
  }
}

// Deduplicate in this browser before sending an event. Vercel gets only
// fixed result/source labels and week numbers, without a browser identifier.
function recordOnce(change) {
  const record = () => {
    try {
      const active = readPilot()
      if (!active) return
      const { pilot, week } = active
      const current = pilot.weeks[week] ??= { matches: [] }
      const send = change(current, week, pilot.weeks)
      if (!send) return
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pilot))
      send()
    } catch {
      // Measurement must never interfere with the lookup.
    }
  }
  // Other tabs on this origin share the same enrollment.
  if (navigator.locks) void navigator.locks.request(STORAGE_KEY, record).catch(() => {})
  else record()
}

export function recordPilotStart() {
  recordOnce((current, week) => {
    if (week !== 1 || current.started) return null
    current.started = true
    return () => sendLookupPilotEvent('rep_pilot_start', { week })
  })
}

export function recordPilotMatch(match, prompted = false) {
  if (!MATCH_TYPES.has(match)) return
  recordOnce((current, week, weeks) => {
    if (!weeks[1]?.started || current.matches.includes(match)) return null
    const firstThisWeek = current.matches.length === 0
    const returned = week > 1 && firstThisWeek && weeks[1].matches.length > 0
    const firstReturn = returned && (week === 2 || !weeks[2]?.matches.length)
    current.matches.push(match)
    return () => sendLookupPilotEvent('rep_pilot_result', {
      week, match, firstThisWeek, returned, firstReturn, source: prompted ? 'update' : 'other',
    })
  })
}

export function recordPilotRecordClick() {
  recordOnce((current, week) => {
    if (!current.matches.length || current.recordClicked) return null
    current.recordClicked = true
    return () => sendLookupPilotEvent('rep_pilot_record_clicked', { week })
  })
}
