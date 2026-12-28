#!/usr/bin/env node
// How many real people came to BallotWatch, and what they did.
//
//   npm run traffic                 this week and the three before it
//   npm run traffic -- --weeks 12
//   npm run traffic -- --json       the numbers only, for other tools
//
// Reads Vercel Web Analytics through the Vercel command line, so it needs no key
// of its own: only `vercel login`. Most page views are automated, so people are
// counted by the real_visit event (src/utils/measure.js), never by page views.
// An automated browser can move a pointer too, so the report also sets apart who
// is probably a program. That happens here only: the site collects them all.
//
// Vercel gives a browser a new number every day, so nobody can be followed from
// one day to the next. People and visitors are therefore added up day by day:
// someone who comes on three days counts three times. Coming back in a later
// week is counted by the browser itself (src/services/lookupCount.js), at most
// once a week. Days are UTC, the only ones Vercel counts by, and weeks start on
// Monday, here as there.

import { execFile } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const DAY = 24 * 60 * 60 * 1000
const COUNTING_SINCE = '2026-12-25' // people and lookups; page views are older
const LOOKED_UP = ['lookup_first', 'lookup_returned'] // a browser sends at most one of these a week
const LOOKUPS = [...LOOKED_UP, 'lookup_again']
// Fields of an event, as the command line names them.
const FROM = "eventData/'from'"
const WEEKS = "eventData/'weeks'"

const dayOf = (moment) => new Date(moment).toISOString().slice(0, 10)
const shift = (day, days) => dayOf(Date.parse(day) + days * DAY)
/** The Monday that a day's week starts on: 2026-12-25 to 2026-12-21. */
export const mondayOf = (day) => shift(day, -((new Date(day).getUTCDay() + 6) % 7))

// Of the 27 visitors of December 25 to 27, 2026, 18 were Linux desktops sent by
// Google, 7 of them within one hour. Android and Chrome OS have names of their own.
const SEARCH_ENGINE = /^(www\.|search\.|[a-z]{2}\.search\.)?(google|bing|duckduckgo|ecosia|yahoo|yandex|baidu|startpage|qwant|brave)\.[a-z.]+$/
export const probablyProgram = (row) => row.osName === 'GNU/Linux' && SEARCH_ENGINE.test(row.referrerHostname || '')

/** The report's two lines. One browser can come from two sites in a day, so people are everybody less the programs. */
export function peopleAndPrograms(people, computers) {
  const programs = total(computers.filter(probablyProgram))
  return `People: ${Math.max(0, total(people) - programs)}\nProbably programs: ${programs}`
}

/** People, lookups, returns and sign-ups by week, newest first, from Vercel's rows per day. */
export function byWeek({ first, today, people, events, computers = [], signUps = [] }) {
  const weeks = {}
  for (let week = mondayOf(today); week >= first; week = shift(week, -7)) {
    if (shift(week, 6) >= COUNTING_SINCE) weeks[week] = { people: 0, probablyPrograms: 0, lookups: 0, lookedUp: 0, returned: 0, openedSignUp: 0, stoppedAtSignUp: 0 }
  }
  const add = (row, key) => { const week = weeks[mondayOf(row.day)]; if (week) week[key] += row.n }
  for (const row of people) add(row, 'people')
  for (const row of computers.filter(probablyProgram)) add(row, 'probablyPrograms')
  for (const row of events) {
    if (LOOKUPS.includes(row.eventName)) add(row, 'lookups')
    if (LOOKED_UP.includes(row.eventName)) add(row, 'lookedUp')
    if (row.eventName === 'lookup_returned') add(row, 'returned')
  }
  // Only a sign-up that a lookup led to: anybody else's says nothing about who stopped there.
  for (const row of signUps.filter((row) => row[FROM] === 'lookup')) {
    const opened = row.eventName === 'signup_opened'
    if (opened) add(row, 'openedSignUp')
    add({ ...row, n: opened ? row.n : -row.n }, 'stoppedAtSignUp')
  }
  for (const week of Object.values(weeks)) week.stoppedAtSignUp = Math.max(0, week.stoppedAtSignUp)
  return weeks
}

/** What the report begins with: the people of this week. */
export function thisWeek(weeks) {
  const [monday, week] = Object.entries(weeks)[0]
  return `This week, since Monday ${monday}
  People who looked up their representatives: ${week.lookedUp}
  Of these, had also done so in an earlier week: ${week.returned}
  People who opened the sign-up from Find my reps: ${week.openedSignUp}
  Of these, made no account (an estimate): ${week.stoppedAtSignUp}`
}

const VIEWS = 'vercel.analytics.page_view.count'
const EVENTS = 'vercel.analytics.event.count'
const EACH_DAY = ['-a', 'unique/visitorId']
const only = (name) => ['--filter', `eventName:${name}`]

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
  const [views, visitors, people, events, sources, pages, computers, signUps, returns] = await Promise.all([
    read(first, VIEWS),
    read(first, VIEWS, ...EACH_DAY),
    read(first, EVENTS, ...EACH_DAY, ...only('real_visit')),
    read(first, EVENTS, '--group-by', 'eventName', '--limit', '50'),
    read(first, EVENTS, ...EACH_DAY, ...only('real_visit'), '--group-by', 'referrerHostname', '--limit', '8'),
    read(first, VIEWS, '--group-by', 'route', '--limit', '10'),
    read(first, EVENTS, ...EACH_DAY, '--filter', 'eventName:real_visit', '--group-by', 'osName', '--group-by', 'referrerHostname', '--limit', '100'),
    read(first, EVENTS, ...EACH_DAY, '--filter', 'eventName:(signup_opened OR signed_up)', '--group-by', 'eventName', '--group-by', FROM),
    read(first, EVENTS, '--filter', 'eventName:rep_lookup', '--group-by', WEEKS, '--limit', '50'),
  ])
  const count = totalBy(events, 'eventName', '')
  const n = (name) => count[name] || 0
  const report = {
    from: first,
    to: today,
    returnedToLookUp: n('lookup_returned'),
    peopleEachDayAddedUp: total(people),
    probablyPrograms: total(computers.filter(probablyProgram)),
    weeks: byWeek({ first, today, people, events, computers, signUps }),
    weeksSinceFirstLookup: totalBy(returns.filter((row) => row[WEEKS] > 0), WEEKS),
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
    peopleFromWithoutPrograms: totalBy(computers.filter((row) => !probablyProgram(row)), 'referrerHostname', 'direct or unknown'),
    pageViews: total(views),
    visitorsEachDayAddedUp: total(visitors),
    viewsByKind: totalBy(pages, 'route', '(before kinds were counted)'),
  }
  if (args.includes('--json')) return console.log(JSON.stringify(report, null, 2))

  const pad = (value, width) => String(value).padStart(width)
  const list = (rows) => Object.entries(rows).map(([k, v]) => `  ${pad(v, 6)}  ${k}`).join('\n') || '  none yet'
  const table = Object.entries(report.weeks).map(([week, w]) => `  ${week}  ${pad(Math.max(0, w.people - w.probablyPrograms), 6)}  ${pad(w.probablyPrograms, 8)}  ${pad(w.lookups, 7)}  ${pad(w.lookedUp, 9)}  ${pad(w.returned, 9)}  ${pad(w.openedSignUp ? w.stoppedAtSignUp : '-', 7)}`).join('\n')
  console.log(`BallotWatch, ${first} to ${today}${first < COUNTING_SINCE ? `. People and lookups are counted since ${COUNTING_SINCE}.` : ''}

${thisWeek(report.weeks)}

${peopleAndPrograms(people, computers)}
Probably a program is a Linux desktop that came from a search engine. It is a guess: a few real Linux readers land there too.

Came back in a later week to look up their representatives: ${report.returnedToLookUp}
Weeks since their first lookup: ${Object.entries(report.weeksSinceFirstLookup).map(([weeks, n]) => `${weeks} (${n} of them)`).join(', ') || 'not counted yet'}

  Week of     People  Programs  Lookups  Looked up  Came back  Stopped
${table}

People are browsers in which somebody moved, tapped, scrolled or typed, added up day
by day: one that came on three days counts three times. It is an estimate.
Looked up and Came back count a browser at most once a week. Safari forgets a site
after a week without a visit, so some who come back count as new. My Representatives
looks up a saved address by itself when it is opened, and that counts too.
Stopped is who opened the sign-up from Find my reps, added up day by day, without
the accounts made there.

Lookups: ${report.lookups} (${report.firstLookups} first ones), no match ${report.lookupsWithoutMatch}, failed ${report.lookupErrors}
Accounts: ${report.newAccounts} created, ${report.signIns} sign-ins
Messages to Congress: ${report.messagesStarted} started, ${report.contactPageButton} presses of the contact page button, ${report.messagesMarkedSent} marked as sent
Shared: ${report.recordsShared} records, ${report.billsShared} bills

Where people came from, without the probable programs
${list(report.peopleFromWithoutPrograms)}

Page views, automated ones included: ${report.pageViews}, from ${report.visitorsEachDayAddedUp} visitors added up day by day
${list(report.viewsByKind)}

AI agents are counted separately: npm run agents:report`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1 })
}
