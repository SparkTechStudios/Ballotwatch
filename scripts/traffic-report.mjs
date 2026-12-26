#!/usr/bin/env node
// How many real people came to BallotWatch, how many looked up who represents
// them, how many of those came back, and how many stopped at the sign-up.
//
//   npm run traffic                 this week and the three before it
//   npm run traffic -- --weeks 12
//   npm run traffic -- --json       the numbers only, for other tools
//
// Reads Vercel Web Analytics through the Vercel command line, so it needs no key
// of its own: only `vercel login`. Most page views are automated, so people are
// counted by the real_visit event (src/utils/measure.js), never by page views.
//
// Vercel gives a browser a new number every day, so nobody can be followed from
// one day to the next. People and visitors are therefore added up day by day:
// someone who comes on three days counts three times. Coming back in a later
// week is counted by the browser itself (src/services/lookupCount.js), at most
// once a week, and so is everybody who looks up a representative. Days are UTC,
// the only ones Vercel counts by, and weeks start on Monday, here as there.

import { execFile } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const DAY = 24 * 60 * 60 * 1000
const COUNTING_SINCE = '2026-12-25' // people and lookups; page views are older
const LOOKED_UP = ['lookup_first', 'lookup_returned'] // a browser sends one of these at most once a week
const LOOKUPS = [...LOOKED_UP, 'lookup_again']

const dayOf = (moment) => new Date(moment).toISOString().slice(0, 10)
const shift = (day, days) => dayOf(Date.parse(day) + days * DAY)
/** The Monday that a day's week starts on: 2026-12-25 to 2026-12-21. */
export const mondayOf = (day) => shift(day, -((new Date(day).getUTCDay() + 6) % 7))

/** People, lookups, returns and sign-ups by week, newest first, from Vercel's rows per day. */
export function byWeek({ first, today, people, events, signUps }) {
  const weeks = {}
  for (let week = mondayOf(today); week >= first; week = shift(week, -7)) {
    if (shift(week, 6) >= COUNTING_SINCE) weeks[week] = { people: 0, lookups: 0, lookedUp: 0, returned: 0, signUpOpened: 0, signUpStopped: 0 }
  }
  const add = (row, key, n = row.n) => { const week = weeks[mondayOf(row.day)]; if (week) week[key] += n }
  for (const row of people) add(row, 'people')
  for (const row of events) {
    if (LOOKUPS.includes(row.eventName)) add(row, 'lookups')
    if (LOOKED_UP.includes(row.eventName)) add(row, 'lookedUp')
    if (row.eventName === 'lookup_returned') add(row, 'returned')
  }
  for (const row of signUps) {
    if (row.eventName === 'signup_opened') add(row, 'signUpOpened')
    add(row, 'signUpStopped', row.eventName === 'signup_opened' ? row.n : -row.n)
  }
  for (const week of Object.values(weeks)) week.signUpStopped = Math.max(0, week.signUpStopped)
  return weeks
}

const VIEWS = 'vercel.analytics.page_view.count'
const EVENTS = 'vercel.analytics.event.count'
const EACH_DAY = ['-a', 'unique/visitorId']
const only = (name) => ['--filter', `eventName:${name}`]
// One field of an event, the way the command line names it.
const FROM = "eventData/'from'"
const WEEKS = "eventData/'weeks'"

function read(first, metric, ...rest) {
  const range = ['--since', `${first}T00:00:00Z`, '--granularity', '1d', '--json']
  const project = ['--project', 'politalapp', '--scope', 'shoberman2s-projects', '--environment', 'production']
  return new Promise((resolve, reject) => {
    execFile('vercel', ['metrics', metric, ...project, ...range, ...rest], { maxBuffer: 32e6 }, (error, out) => {
      let body
      try { body = JSON.parse(out.slice(out.indexOf('{'))) } catch { return reject(new Error(`${metric}: ${error?.message || 'no answer'}`)) }
      if (body.error) return reject(new Error(`${metric}: ${body.error.message}`))
      const number = (row) => Number(Object.entries(row).find(([k]) => k.startsWith('vercel_'))?.[1]) || 0
      resolve((body.data || []).map((row) => ({ ...row, day: dayOf(row.timestamp), n: number(row) })))
    })
  })
}

const total = (rows) => rows.reduce((sum, row) => sum + row.n, 0)
function totalBy(rows, field, none) {
  const totals = {}
  for (const row of rows) totals[row[field] || none] = (totals[row[field] || none] || 0) + row.n
  return Object.fromEntries(Object.entries(totals).filter(([, n]) => n).sort(([, a], [, b]) => b - a))
}

async function main() {
  const args = process.argv.slice(2)
  const howMany = Math.max(1, Math.floor(Number(args[args.indexOf('--weeks') + 1])) || 4)
  const today = dayOf(Date.now())
  const first = shift(mondayOf(today), -7 * (howMany - 1))
  const [views, visitors, people, events, sources, pages, signUps, returns] = await Promise.all([
    read(first, VIEWS),
    read(first, VIEWS, ...EACH_DAY),
    read(first, EVENTS, ...EACH_DAY, ...only('real_visit')),
    read(first, EVENTS, '--group-by', 'eventName', '--limit', '50'),
    read(first, EVENTS, ...EACH_DAY, ...only('real_visit'), '--group-by', 'referrerHostname', '--limit', '8'),
    read(first, VIEWS, '--group-by', 'route', '--limit', '10'),
    read(first, EVENTS, ...EACH_DAY, ...only('(signup_opened OR signed_up)'), '--group-by', 'eventName', '--group-by', FROM, '--limit', '50'),
    read(first, EVENTS, ...only('lookup_returned'), '--group-by', WEEKS, '--limit', '100'),
  ])
  const count = totalBy(events, 'eventName', '')
  const n = (name) => count[name] || 0
  const signUp = (name) => totalBy(signUps.filter((row) => row.eventName === name), FROM, 'other')
  const report = {
    from: first,
    to: today,
    returnedToLookUp: n('lookup_returned'),
    peopleEachDayAddedUp: total(people),
    weeks: byWeek({ first, today, people, events, signUps }),
    weeksSinceFirstLookup: totalBy(returns, WEEKS, 'unknown'),
    signUpOpened: signUp('signup_opened'),
    signUpFinished: signUp('signed_up'),
    lookups: LOOKUPS.reduce((sum, name) => sum + n(name), 0),
    firstLookups: n('lookup_first'),
    lookupsWithoutMatch: n('lookup_no_match'),
    lookupErrors: n('lookup_error'),
    newAccounts: n('signed_up'),
    signIns: n('signed_in'),
    messagesStarted: n('draft_opened'),
    contactPageButton: n('contact_page_opened'),
    messagesMarkedSent: n('message_sent_confirmed'),
    recordsShared: n('record_shared'),
    billsShared: n('bill_shared'),
    peopleFrom: totalBy(sources, 'referrerHostname', 'direct or unknown'),
    pageViews: total(views),
    visitorsEachDayAddedUp: total(visitors),
    viewsByKind: totalBy(pages, 'route', '(before kinds were counted)'),
  }
  console.log(args.includes('--json') ? JSON.stringify(report, null, 2) : asText(report))
}

/** The report in words. This week comes first. */
export function asText(report) {
  const { from, to } = report
  const pad = (value, width) => String(value).padStart(width)
  const list = (rows) => Object.entries(rows).map(([k, v]) => `  ${pad(v, 6)}  ${k}`).join('\n') || '  none yet'
  const table = Object.entries(report.weeks).map(([week, w]) => `  ${week}  ${pad(w.people, 6)}  ${pad(w.lookups, 7)}  ${pad(w.lookedUp, 9)}  ${pad(w.returned, 9)}  ${pad(w.signUpOpened, 7)}  ${pad(w.signUpStopped, 7)}`).join('\n')
  const [monday, now] = Object.entries(report.weeks)[0]
  const after = Object.entries(report.weeksSinceFirstLookup).map(([weeks, n]) => `${n} after ${weeks} week${weeks === '1' ? '' : 's'}`).join(', ')
  const all = ({ lookup = 0, other = 0 }) => lookup + other
  return `BallotWatch, ${from} to ${to}${from < COUNTING_SINCE ? `. People and lookups are counted since ${COUNTING_SINCE}, the sign-up since a few days later.` : ''}

This week, since Monday ${monday}:
  ${pad(now.lookedUp, 6)}  people looked up their representatives
  ${pad(now.returned, 6)}  of them had done so in an earlier week
  ${pad(now.signUpStopped, 6)}  people stopped at the sign-up: they opened it and made no account

Came back in a later week to look up their representatives: ${report.returnedToLookUp}

  Week of     People  Lookups  Looked up  Came back  Sign-up  Stopped
${table}

People are browsers in which somebody moved, tapped, scrolled or typed, added up day
by day: one that came on three days counts three times. It is an estimate.
Looked up and Came back count a browser at most once a week, however many lookups it
makes. One that keeps nothing between visits is only in Lookups. Safari forgets a site
after a week without a visit, so some who come back count as new. My Representatives
looks up a saved address by itself when it is opened, and that counts too.
Sign-up counts who opened it, added up day by day. Stopped leaves out those who made
an account.

Weeks since the first lookup, for everyone who came back: ${after || 'nobody yet'}
Sign-up: ${all(report.signUpOpened)} opened it, ${report.signUpOpened.lookup || 0} of them after a lookup. ${all(report.signUpFinished)} made an account, ${report.signUpFinished.lookup || 0} of them after a lookup
Lookups: ${report.lookups} (${report.firstLookups} first ones), no match ${report.lookupsWithoutMatch}, failed ${report.lookupErrors}
Accounts: ${report.newAccounts} created, ${report.signIns} sign-ins
Messages to Congress: ${report.messagesStarted} started, ${report.contactPageButton} presses of the contact page button, ${report.messagesMarkedSent} marked as sent
Shared: ${report.recordsShared} records, ${report.billsShared} bills

Where people came from
${list(report.peopleFrom)}

Page views, automated ones included: ${report.pageViews}, from ${report.visitorsEachDayAddedUp} visitors added up day by day
${list(report.viewsByKind)}

AI agents are counted separately: npm run agents:report`
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1 })
}
