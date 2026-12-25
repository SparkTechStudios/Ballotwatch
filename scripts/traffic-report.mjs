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
//
// Vercel gives a browser a new number every day, so nobody can be followed from
// one day to the next. People and visitors are therefore added up day by day:
// someone who comes on three days counts three times. Coming back in a later
// week is counted by the browser itself (src/services/lookupCount.js), at most
// once a week. Days are UTC, and weeks start on Monday.

import { execFile } from 'node:child_process'

const DAY = 24 * 60 * 60 * 1000
const COUNTING_SINCE = Date.UTC(2026, 11, 25) // people and lookups; page views are older
const args = process.argv.slice(2)
const howMany = Math.max(1, Math.floor(Number(args[args.indexOf('--weeks') + 1])) || 4)
const iso = (time) => new Date(time).toISOString().slice(0, 10)
const monday = (time) => time - ((time / DAY + 3) % 7) * DAY
const today = Math.floor(Date.now() / DAY) * DAY
const firstDay = monday(today) - (howMany - 1) * 7 * DAY

const PROJECT = ['--project', 'politalapp', '--scope', 'shoberman2s-projects', '--environment', 'production']
const RANGE = ['--since', new Date(firstDay).toISOString(), '--granularity', '1d', '--json']
const VIEWS = 'vercel.analytics.page_view.count'
const EVENTS = 'vercel.analytics.event.count'
const EACH_DAY = ['-a', 'unique/visitorId']

function read(metric, ...rest) {
  return new Promise((resolve, reject) => {
    execFile('vercel', ['metrics', metric, ...PROJECT, ...RANGE, ...rest], { maxBuffer: 32e6 }, (error, out) => {
      let body
      try { body = JSON.parse(out.slice(out.indexOf('{'))) } catch { return reject(new Error(`${metric}: ${error?.message || 'no answer'}`)) }
      if (body.error) return reject(new Error(`${metric}: ${body.error.message}`))
      const withNumber = (row) => ({ ...row, n: Number(Object.entries(row).find(([k]) => k.startsWith('vercel_'))?.[1]) || 0 })
      const rows = (body.summary || []).map(withNumber)
      resolve({ total: rows.reduce((sum, row) => sum + row.n, 0), rows, daily: (body.data || []).map(withNumber) })
    })
  })
}

const only = (name) => ['--filter', `eventName:${name}`]
const [views, visitors, people, events, sources, pages] = await Promise.all([
  read(VIEWS),
  read(VIEWS, ...EACH_DAY),
  read(EVENTS, ...EACH_DAY, ...only('real_visit')),
  read(EVENTS, '--group-by', 'eventName', '--limit', '50'),
  read(EVENTS, ...EACH_DAY, ...only('real_visit'), '--group-by', 'referrerHostname', '--limit', '8'),
  read(VIEWS, '--group-by', 'route', '--limit', '10'),
]).catch((error) => { console.error(error.message); process.exit(1) })

const LOOKUPS = ['lookup_first', 'lookup_returned', 'lookup_again']
const weeks = {}
for (let week = firstDay; week <= today; week += 7 * DAY) {
  if (week + 7 * DAY > COUNTING_SINCE) weeks[iso(week)] = { people: 0, lookups: 0, returned: 0 }
}
const add = (row, key) => { const week = weeks[iso(monday(Date.parse(row.timestamp)))]; if (week) week[key] += row.n }
for (const row of people.daily) add(row, 'people')
for (const row of events.daily) {
  if (LOOKUPS.includes(row.eventName)) add(row, 'lookups')
  if (row.eventName === 'lookup_returned') add(row, 'returned')
}

const count = Object.fromEntries(events.rows.map((row) => [row.eventName, row.n]))
const n = (name) => count[name] || 0
const report = {
  from: iso(firstDay),
  to: iso(today),
  returnedToLookUp: n('lookup_returned'),
  peopleEachDayAddedUp: people.total,
  weeks,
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
  peopleFrom: Object.fromEntries(sources.rows.map((row) => [row.referrerHostname || 'direct or unknown', row.n])),
  pageViews: views.total,
  visitorsEachDayAddedUp: visitors.total,
  viewsByKind: Object.fromEntries(pages.rows.map((row) => [row.route || '(before kinds were counted)', row.n])),
}

if (args.includes('--json')) console.log(JSON.stringify(report, null, 2))
else {
  const pad = (value, width) => String(value).padStart(width)
  const list = (rows) => Object.entries(rows).map(([k, v]) => `  ${pad(v, 6)}  ${k}`).join('\n') || '  none yet'
  const table = Object.entries(weeks).sort(([a], [b]) => b.localeCompare(a))
    .map(([week, w]) => `  ${week}  ${pad(w.people, 6)}  ${pad(w.lookups, 7)}  ${pad(w.returned, 9)}`).join('\n')
  console.log(`BallotWatch, ${report.from} to ${report.to}, UTC${firstDay < COUNTING_SINCE ? `. People and lookups are counted since ${iso(COUNTING_SINCE)}.` : ''}

Came back in a later week to look up their representatives: ${report.returnedToLookUp}

  Week of     People  Lookups  Came back
${table}

People are added up day by day: someone who came on three days counts three times.
Coming back counts at most once a week for each browser.

Lookups: ${report.lookups} (${report.firstLookups} first ones), no match ${report.lookupsWithoutMatch}, failed ${report.lookupErrors}
Accounts: ${report.newAccounts} created, ${report.signIns} sign-ins
Messages to Congress: ${report.messagesStarted} started, ${report.contactPageButton} went on to the contact page, ${report.messagesMarkedSent} marked as sent
Shared: ${report.recordsShared} records, ${report.billsShared} bills

Where people came from
${list(report.peopleFrom)}

Page views, automated ones included: ${report.pageViews}, from ${report.visitorsEachDayAddedUp} visitors added up day by day
${list(report.viewsByKind)}

AI agents are counted separately: npm run agents:report`)
}
