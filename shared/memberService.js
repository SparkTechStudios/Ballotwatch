// Who serves in Congress, since when, and until when: one rule for the website,
// the served pages, Markdown, structured data, the record card, share images,
// the members index and the MCP tools. The iPhone app has a twin,
// MemberService.swift. Both run on test/fixtures/memberService.json.
//
// The rule reads a member's rows in member_congress_terms, one per Congress,
// chamber and stretch of service. etl/memberTerms.ts keeps their dates in line
// with a public list of members and names that list in `source`. So:
//
//   serving   an open row in the Congress that sits now, and the list stands
//             behind it
//   left      every row that counts has an end date
//   unknown   anything else: no rows, an open row nobody checked, or a new
//             Congress whose members the list does not carry yet
//
// Unknown makes neither claim: no "Serving since", and no "Former".

import { getSeatedCongress } from './congressCalendar.js'

/** What etl/memberTerms.ts writes into `source` for a row the public list stands behind. */
export const TERMS_LIST = 'congress_legislators'

/** The columns the rule reads. */
export const TERM_COLUMNS = 'congress, chamber, state, district, party, term_start, term_end, source'

// Terms end on January 3, the next ones can begin a few days later, and a
// member who moves to the other chamber can spend some days between seats.
// Since 1973 no such pause was longer than 12 days, and the shortest real break
// lasted 220.
const SAME_SERVICE_DAYS = 31

const DAY_MS = 24 * 60 * 60 * 1000
const dayMs = (iso) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
const daysBetween = (from, to) => Math.round((dayMs(to) - dayMs(from)) / DAY_MS)
const yearOf = (iso) => Number(iso.slice(0, 4))

function dateOnly(value) {
  const day = String(value ?? '').slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null
}

// A row whose dates somebody has checked: it says when the seat was given up,
// or the public list stands behind it.
const isChecked = (row) => Boolean(dateOnly(row?.term_end)) || String(row?.source ?? '').includes(TERMS_LIST)

/** January 3 of the year a Congress begins, which is also the last day of the one before. */
export function congressFirstDay(congress) {
  return `${1789 + (Number(congress) - 1) * 2}-01-03`
}

/** Today's date in Washington. */
export function washingtonDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

// Full years served, breaks not counted.
function fullYears(spells, today) {
  let years = 0
  let days = 0
  for (const { start, end } of spells) {
    const last = end ?? today
    let whole = yearOf(last) - yearOf(start)
    let anniversary = `${yearOf(start) + whole}${start.slice(4)}`
    if (anniversary > last) {
      whole -= 1
      anniversary = `${yearOf(start) + whole}${start.slice(4)}`
    }
    years += whole
    days += daysBetween(anniversary, last)
  }
  return years + Math.floor(days / 365)
}

/**
 * @param {Array<object>} rows one member's member_congress_terms rows: congress,
 *   chamber, state, district, party, term_start, term_end, source
 * @param {Date} now
 * @param {string | null} lastVote the day of the newest roll call that lists
 *   them. More than a month after the last day we know, it says that they are
 *   back and the list does not have it yet: then nobody can say "former".
 * @returns {{
 *   status: 'serving' | 'left' | 'unknown',
 *   since: string | null,      first day of the service without a break that runs now, or ran last
 *   until: string | null,      last day, for somebody who left
 *   earlier: Array<{ start: string, end: string }>,  stretches before that, oldest first
 *   years: number | null,      full years served, breaks not counted
 *   seat: object | null,       the row of the seat they hold, or held last
 *   seatSince: string | null,  first day in that chamber without a break
 *   seated: number,            the Congress that sits now
 *   awaiting: number | null,   that Congress, while the list does not say yet whether they are in it
 * }}
 */
export function memberService(rows, now = new Date(), lastVote = null) {
  const seated = getSeatedCongress(now)
  const today = washingtonDate(now)
  const terms = (rows || [])
    .map((row) => {
      const end = dateOnly(row?.term_end)
      return {
        row,
        congress: Number(row?.congress),
        start: dateOnly(row?.term_start),
        end: end && end <= today ? end : null,
        checked: isChecked(row),
      }
    })
    .filter((t) => t.start && t.start <= today && t.congress <= seated)
    .sort((a, b) => a.congress - b.congress || a.start.localeCompare(b.start))

  const checked = terms.filter((t) => t.checked)
  const holding = checked.filter((t) => !t.end && t.congress === seated).at(-1)
  const lastEnded = checked.filter((t) => t.end).at(-1)
  // An open row that is not older than the last known end: nobody has said yet
  // whether the member stayed. An older one is a leftover and says nothing.
  const open = terms.filter((t) => !t.end && (!lastEnded || t.congress >= lastEnded.congress)).at(-1)

  const isBack = Boolean(lastEnded && dateOnly(lastVote) && daysBetween(lastEnded.end, dateOnly(lastVote)) > SAME_SERVICE_DAYS)

  if (!holding && (open || !lastEnded || isBack)) {
    return {
      status: 'unknown',
      since: null,
      until: null,
      earlier: [],
      years: null,
      seat: terms.at(-1)?.row ?? null,
      seatSince: null,
      seated,
      awaiting: open?.congress === seated - 1 ? seated : null,
    }
  }

  const seat = holding ?? lastEnded
  // Rows joined into stretches of service, in either chamber.
  const join = (list) => {
    const spells = []
    for (const t of list) {
      const end = t.end ?? (t.congress < seated ? congressFirstDay(t.congress + 1) : null)
      const before = spells.at(-1)
      if (before && (!before.end || daysBetween(before.end, t.start) <= SAME_SERVICE_DAYS)) {
        before.end = before.end && end ? (end > before.end ? end : before.end) : null
      } else spells.push({ start: t.start, end })
    }
    return spells
  }
  const spells = join(checked)
  const last = spells.at(-1)
  return {
    status: holding ? 'serving' : 'left',
    since: last.start,
    until: holding ? null : last.end,
    earlier: spells.slice(0, -1),
    years: fullYears(spells, today),
    seat: seat.row,
    seatSince: join(checked.filter((t) => t.row.chamber === seat.row.chamber)).at(-1).start,
    seated,
    awaiting: null,
  }
}

const VOTE_READ = 1000
const IDS_PER_READ = 60

/**
 * The list of members can be days behind somebody who came back. For members
 * whose dates say that they left: the day of the newest roll call that lists
 * them again, more than a month later. Give it to memberService as `lastVote`.
 * A member without such a vote is not in the answer.
 *
 * @param {object} client any supabase-js client
 * @param {Map<string, Array<object>>} rowsById each member's rows
 * @returns {Promise<Map<string, string>>} throws when the votes cannot be read
 */
export async function votesSinceLeaving(client, rowsById, now = new Date()) {
  const left = []
  for (const [id, rows] of rowsById) {
    const { status, until } = memberService(rows, now)
    if (status !== 'left') continue
    const day = new Date(dayMs(until) + SAME_SERVICE_DAYS * DAY_MS).toISOString().slice(0, 10)
    left.push(`and(politician_id.eq.${id},voted_at.gt.${day})`)
  }
  const found = new Map()
  for (let i = 0; i < left.length; i += IDS_PER_READ) {
    const { data, error } = await client.from('votes').select('politician_id, voted_at')
      .or(left.slice(i, i + IDS_PER_READ).join(',')).order('voted_at', { ascending: false }).limit(VOTE_READ)
    if (error) throw new Error(`votes: ${error.message}`)
    for (const { politician_id: id, voted_at: day } of data || []) if (!found.has(id)) found.set(id, day)
  }
  return found
}

// ---------- the words every surface uses ----------

/** "December 15, 2026" */
export function longDate(iso) {
  return new Date(dayMs(iso)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
}

// The day one Congress ends and the next begins needs no more than its year.
const isTurn = (iso) => iso.slice(4) === '-01-03' && yearOf(iso) % 2 === 1
const sayDay = (iso) => (isTurn(iso) ? iso.slice(0, 4) : longDate(iso))
const sayYears = ({ start, end }) => (yearOf(start) === yearOf(end) ? `in ${yearOf(end)}` : `from ${yearOf(start)} to ${yearOf(end)}`)
const list = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts.join(''))

const ordinal = (n) => {
  const v = Number(n) % 100
  const s = ['th', 'st', 'nd', 'rd']
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}

/** For the first hours or days of a Congress, while the list does not say who sits in it. */
export function newCongressNote(congress) {
  return `The ${ordinal(congress)} Congress began ${longDate(congressFirstDay(congress))}. We are still updating who serves in it.`
}

/**
 * How long somebody has served or did serve, in a sentence or two:
 *   "Serving since 2019, 7 years in Congress."
 *   "Serving since December 15, 2026. Served before from 1993 to 2025."
 *   "Served from 1995 to July 11, 2026."
 * Empty when we cannot say.
 */
export function serviceSentence(service) {
  if (service.status === 'unknown') return service.awaiting ? newCongressNote(service.awaiting) : ''
  const { since, until, earlier, years } = service
  if (service.status === 'left') {
    const from = yearOf(since) === yearOf(until) ? longDate(since) : yearOf(since)
    return `Served ${list([...earlier.map(sayYears), `from ${from} to ${longDate(until)}`])}.`
  }
  if (earlier.length) return `Serving since ${sayDay(since)}. Served before ${list(earlier.map(sayYears))}.`
  return `Serving since ${yearOf(since)}${years > 0 ? `, ${years} year${years === 1 ? '' : 's'} in Congress` : ''}.`
}

/**
 * The time one row covers, for a member's Congress history: "2023 to 2025",
 * "2025 to July 11, 2026", "since 2025", "since July 14, 2026". A row for the
 * Congress that sits now says "since" only for a member who serves. A row that
 * nobody checked says nothing: the member may not have served in it.
 */
export function termSpan(row, service) {
  const start = dateOnly(row?.term_start)
  if (!start) return ''
  const end = dateOnly(row.term_end)
  if (!isChecked(row)) return ''
  if (!end && Number(row.congress) >= service.seated) return service.status === 'serving' ? `since ${sayDay(start)}` : ''
  return `${sayDay(start)} to ${sayDay(end ?? congressFirstDay(Number(row.congress) + 1))}`
}
