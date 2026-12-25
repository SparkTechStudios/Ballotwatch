// Shared roll-call helpers for the server, the website and the ETL: id parsing,
// tally sanity, and the result word. The result is NOT stored in the database.
// A Senate vote ends the way the Senate's own lists say
// (shared/senateResults.generated.js); a House result is worked out from the
// question and the tally (suspension of the rules needs two-thirds, everything
// else a simple majority).

import { SENATE_RESULTS } from '../../shared/senateResults.generated.js'

export const CHAMBER_SIZE = { House: 435, Senate: 100 }

// "house-119-2-225" -> { chamberKey:'house', chamber:'House', congress:119, session:2, roll:225 }
export function parseRollCallId(id) {
  const m = /^(house|senate)-(\d+)-(\d+)-(\d+)$/.exec(String(id || '').toLowerCase())
  if (!m) return null
  return {
    chamberKey: m[1],
    chamber: m[1] === 'senate' ? 'Senate' : 'House',
    congress: Number(m[2]),
    session: Number(m[3]),
    roll: Number(m[4]),
  }
}

export function buildRollCallId({ congress, chamber, session, roll }) {
  const key = String(chamber || '').toLowerCase()
  if (!['house', 'senate'].includes(key)) return null
  const c = Number(congress), s = Number(session), r = Number(roll)
  if (![c, s, r].every((n) => Number.isInteger(n) && n > 0)) return null
  return `${key}-${c}-${s}-${r}`
}

// Calendar year of a session of Congress. Since the 20th Amendment each
// Congress meets for two sessions, the first in the odd year it convenes
// (1789 + 2 * (congress - 1)) and the second in the following even year:
// 119th Congress session 1 = 2025, session 2 = 2026. Returns null for anything
// else (a rare pre-1990 third session predates the online Clerk record).
export function sessionYear(congress, session) {
  const c = Number(congress), s = Number(session)
  if (!Number.isInteger(c) || c < 1 || (s !== 1 && s !== 2)) return null
  return 1789 + 2 * (c - 1) + (s - 1)
}

// The official record of a roll call: the House Clerk page
// (clerk.house.gov/Votes/{session year}{roll}) or the Senate LIS page
// (vote{congress}{session}/vote_{congress}_{session}_{roll:05}.htm). Takes a
// roll-call id ("house-119-1-123") or its parts. The one place these URLs are
// built: the ETL, the open-data exporter, the API, and the repair script all
// call it. Never derive the year from the clock: a 2025 vote loaded in 2026
// is still the 2025 record.
export function officialRollCallUrl(idOrParts) {
  const p = typeof idOrParts === 'string'
    ? parseRollCallId(idOrParts)
    : parseRollCallId(buildRollCallId(idOrParts || {}))
  if (!p) return null
  if (p.chamberKey === 'house') {
    const year = sessionYear(p.congress, p.session)
    return year ? `https://clerk.house.gov/Votes/${year}${p.roll}` : null
  }
  if (p.session !== 1 && p.session !== 2) return null
  return `https://www.senate.gov/legislative/LIS/roll_call_votes/vote${p.congress}${p.session}/vote_${p.congress}_${p.session}_${String(p.roll).padStart(5, '0')}.htm`
}

// The source URL to show for a stored vote row: the official record derived
// from its roll-call id, falling back to the stored value only when the id
// cannot be parsed. Older rows carry a House Clerk URL with the wrong year.
export function voteSourceUrl(rollCallId, storedUrl) {
  return officialRollCallUrl(rollCallId) || storedUrl || null
}

export function rollCallPath(id) {
  const p = parseRollCallId(id)
  if (!p) return null
  return `/vote/${p.congress}/${p.chamberKey}/${p.session}/${p.roll}`
}

// Reject impossible totals (double-counted ETL rows) and empty rows.
export function saneTally(yea, nay, chamber) {
  if (yea == null || nay == null) return false
  const total = yea + nay
  return total > 0 && total <= (CHAMBER_SIZE[chamber] || 435)
}

export function tallyFromStats(stats) {
  if (!stats) return { yea: null, nay: null }
  const yea = (stats.dem_yea || 0) + (stats.rep_yea || 0) + (stats.ind_yea || 0)
  const nay = (stats.dem_nay || 0) + (stats.rep_nay || 0) + (stats.ind_nay || 0)
  return { yea, nay }
}

// ---------- the result word ----------

// A Senate tie the lists do not reach yet: the Vice President may have broken it.
export const TIED = 'Tied'

// The House puts a veto to the vote in the Constitution's words: "Passage,
// Objections of the President To The Contrary Notwithstanding".
const VETO = /overrid|veto|objections of the president/

// What a Senate vote was about, and its two words: it succeeded, it failed.
// The first match wins.
const SENATE_WORDS = [
  [/cloture/, 'cloture', 'Cloture invoked', 'Cloture rejected'],
  [VETO, 'veto', 'Veto overridden', 'Veto sustained'],
  [/treaty|ratification/, 'treaty', 'Ratified', 'Not ratified'],
  [/\bmotion\b|proceed/, 'motion', 'Motion agreed to', 'Motion rejected'],
  [/decision of the chair/, 'ruling', 'Ruling upheld', 'Ruling overturned'],
  [/point of order|\bin order\b/, 'point', 'Point of order upheld', 'Point of order rejected'],
  [/nominat|confirm/, 'nomination', 'Confirmed', 'Rejected'],
  [/\b(amdt|admt|amendment)\b/, 'amendment', 'Amendment agreed to', 'Amendment rejected'],
  [/passage|resolution|\bbill\b|conference report/, 'measure', 'Passed', 'Failed'],
  [/(?:)/, 'other', 'Agreed to', 'Rejected'],
]

// The letter the Senate's lists give a roll call (y, n or v), or null when they
// do not reach it.
function senateRecord(rollCallId) {
  const p = parseRollCallId(rollCallId)
  if (p?.chamberKey !== 'senate') return null
  const letter = SENATE_RESULTS.sessions[`${p.congress}-${p.session}`]?.outcomes[p.roll - 1]
  return letter && letter !== '-' ? letter : null
}

export const hasOfficialResult = (rollCallId) => senateRecord(rollCallId) != null
export const vicePresidentBrokeTie = (rollCallId) => senateRecord(rollCallId) === 'v'

// What the count alone proves about a Senate vote: true, false, TIED or null.
// Bills, amendments and motions can each be put to a 60-vote test by agreement,
// and nothing we store says when one was. So a yes majority under 60 proves
// nothing, except on a nomination.
function countProves(kind, question, subject, description, yea, nay) {
  if (yea === nay) return TIED
  // A ruling can stand on fewer yes than no, and a point of order can be asked
  // either way round.
  if (['ruling', 'point', 'other'].includes(kind)) return null
  if (nay > yea) return false
  const twoThirds = kind === 'veto' || kind === 'treaty'
    || (kind === 'motion' && [question, subject].some((text) => /^(\S+ ){0,2}motion to suspend\b/.test(text)))
    || (kind === 'measure' && /proposing an amendment to the constitution/i.test(description))
  if (twoThirds) return yea * 3 >= (yea + nay) * 2
  // "Motion to Invoke Cloture: Jane Doe to be Under Secretary of State". A
  // resolution about nominations is not one, so only the words before the first
  // bill or resolution count.
  const lead = subject.split(/\b(?:h\.? ?r|s|res)\.? ?\d/)[0]
  const nominee = kind === 'nomination' || (['cloture', 'motion'].includes(kind) && /\bnominations?\b|\bto be\b/.test(lead))
  return nominee || yea >= 60 ? true : null
}

function senateResult(question, yea, nay, description, rollCallId) {
  // The Senate names the subject before the first semicolon. Amendments and
  // budget waivers are stored without a question, so there the subject decides.
  const subject = String(description || '').split(';')[0].toLowerCase()
  const asked = String(question || '').toLowerCase() || subject
  const [, kind, yes, no] = SENATE_WORDS.find(([re]) => re.test(asked))
  const record = senateRecord(rollCallId)
  const passed = record ? record !== 'n' : countProves(kind, asked, subject, description, yea, nay)
  if (passed == null || passed === TIED) return passed
  if (!passed && kind === 'measure' && yea === nay) return 'Failed on a tie'
  return passed ? yes : no
}

// How a roll call ended, in the site's words, or null when the record does not
// prove it. Never call it with a tally that failed saneTally.
//
// Senate: the outcome is the official one. A vote newer than the lists says
// only what its count proves (countProves above).
// House: suspension of the rules and veto overrides need two-thirds,
// everything else a simple majority.
export function deriveResult(question, yea, nay, chamber = null, description = null, rollCallId = null) {
  if (yea == null || nay == null) return null
  if (chamber === 'Senate') return senateResult(question, yea, nay, description, rollCallId)
  const q = String(question || '').toLowerCase()
  const text = `${q} ${String(description || '').toLowerCase()}`
  const total = yea + nay
  const twoThirds = total > 0 && yea / total >= 2 / 3
  // The description says what a cloture motion is about (a nomination or a
  // bill); for every other question only the question text decides.
  const nominationCloture = /nominat|confirm/.test(text)
  const nominationQuestion = /nominat|confirm/.test(q)
  if (q.includes('cloture')) {
    if (yea >= 60) return 'Cloture invoked'
    if (nominationCloture) return yea > nay ? 'Cloture invoked' : 'Cloture rejected'
    if (yea <= nay) return 'Cloture rejected'
    return null // majority but under 60 on a motion whose threshold we cannot tell
  }
  if (VETO.test(q)) return twoThirds ? 'Veto overridden' : 'Veto sustained'
  if (q.includes('treaty') || q.includes('ratification')) return twoThirds ? 'Ratified' : 'Not ratified'
  if (q.includes('suspend')) return twoThirds ? 'Passed' : 'Failed'
  if (/\bmotion\b/.test(q) || q.includes('proceed')) return yea > nay ? 'Motion agreed to' : 'Motion rejected'
  if (nominationQuestion) return yea > nay ? 'Confirmed' : 'Rejected'
  if (yea === nay) return 'Failed on a tie'
  return yea > nay ? 'Passed' : 'Failed'
}

export function resultKind(result) {
  if (!result || result === TIED) return null
  const r = result.toLowerCase()
  if (r.startsWith('passed') || r.includes('invoked') || r.includes('confirmed') || r.includes('agreed') || r.includes('overridden') || r === 'ratified') return 'passed'
  return r.endsWith(' upheld') ? 'passed' : 'failed'
}
