// What Congress.gov's official steps prove about a bill on the House's weekly
// schedule, also when it passed without a counted vote: the House passed it or
// turned it down, and what became of it at the President's desk.

import { proxyUpstream } from './upstreamProxy.js'
import { easternDate } from './floorSchedule.js'

const MINUTE_MS = 60 * 1000
// Older weeks are left out: one request for a week costs a read per bill.
const RECENT_MS = 28 * 24 * 60 * MINUTE_MS

// What the House was asked opens the step: "On motion to suspend the rules and
// pass the bill Agreed to by voice vote." The Library of Congress may put
// "Passed House: " before it. Any other motion is a step on the way, also "On
// ordering the previous question on the motion to agree to the Senate
// amendment", and its result is not the bill's.
const QUESTION = /^(?:(?:passed|agreed to|failed of|resolving)\b.*?\bhouse(?: actions)?:? )?on (?:passage|agreeing to the (?:resolution|conference report)|motion (?:to|that the house) (?:suspend the rules and (?:pass|agree|concur)|(?:agree to|concur in) the senate amendments?))\b/i
const RESULT = /\b(not (?:passed|agreed to)|failed|rejected|passed|agreed to)(?: in (?:the )?house)?(?: (by voice vote|without objection)| by (?:the yeas|recorded vote)|\.|$)/i
// The Library of Congress numbers the decisions. The number counts, whatever the words are.
const NUMBERED = { 8000: 'passed', 9000: 'failed' }
// The first that happened says where the bill is now.
const AFTERWARDS = [
  ['law', /^(signed by president|became (public|private) law)/i],
  ['vetoed', /^(pocket )?vetoed by president/i],
  ['with_president', /^presented to president/i],
]

function houseDecision({ text, actionCode, actionDate: date }) {
  const question = QUESTION.exec(text)
  const [, word, how] = (question && RESULT.exec(text.slice(question[0].length))) || []
  const step = NUMBERED[actionCode] || (word && (/^(passed|agreed)/i.test(word) ? 'passed' : 'failed'))
  return step && { step, how: how?.toLowerCase() ?? null, date }
}

/** The steps since that Monday: the House's latest decision, then the President's part. `actions` come newest first. */
export function provenSteps(actions, week) {
  const since = actions.filter((a) => a.actionDate >= week)
  const afterwards = AFTERWARDS.map(([step, words]) => {
    const found = since.find((a) => words.test(a.text))
    return found && { step, how: null, date: found.actionDate }
  })
  return [since.map(houseDecision).find(Boolean), afterwards.find(Boolean)].filter(Boolean)
}

async function read(billId, week) {
  const url = `/api/proxy/congress/bill/${billId.replaceAll('-', '/')}/actions?limit=250`
  const { status, body } = await proxyUpstream({ service: 'congress', method: 'GET', url, env: process.env })
  const { actions, pagination } = status === 200 ? JSON.parse(body) : {}
  // Every bill has at least the step that it was introduced.
  if (!actions?.length) throw new Error(`no steps of ${billId} (${status})`)
  // The newest come first. A decision may stand among those left out, unless the list goes back past that Monday.
  if (pagination?.count > actions.length && actions.at(-1).actionDate >= week) throw new Error(`not all steps of ${billId}`)
  return provenSteps(actions, week)
}

const kept = new Map()
export const _resetOfficialSteps = () => kept.clear()

// An answer is kept for an hour, a failure for a minute.
function keptSteps(key, billId, week) {
  const hit = kept.get(key)
  if (hit && Date.now() < hit.until) return hit.steps
  const entry = { until: Date.now() + 60 * MINUTE_MS, steps: read(billId, week) }
  entry.steps.catch(() => { entry.until = Date.now() + MINUTE_MS })
  kept.set(key, entry)
  return entry.steps
}

export const stepsKey = (billId, week) => `${billId}|${week}`

/**
 * stepsKey -> the bill's steps, [] when they show no decision, or null when
 * Congress.gov did not give them all within `waitMs`. A late answer is kept for
 * the next reader. Never throws.
 */
export async function officialSteps(weeks, waitMs) {
  const late = new Promise((done) => { setTimeout(done, waitMs, null) })
  const day = (ms) => easternDate(new Date(ms)).toISOString().slice(0, 10)
  const bills = weeks.filter((w) => w.week >= day(Date.now() - RECENT_MS))
    .flatMap((w) => w.items.filter((i) => i.bill_id).map((i) => [stepsKey(i.bill_id, w.week), i.bill_id, w.week]))
  return new Map(await Promise.all(bills.map(async ([key, billId, week]) => [
    key, week > day(Date.now()) ? [] : await Promise.race([keptSteps(key, billId, week).catch(() => null), late]),
  ])))
}

/** True when a bill's steps could not be read: such an answer is cached briefly. */
export const stepsMissing = (schedule) => !!schedule?.weeks.some((w) => w.items.some((i) => i.official_steps === null))
