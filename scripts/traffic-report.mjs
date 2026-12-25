#!/usr/bin/env node
// How many real people came to BallotWatch, and what they did.
//
//   npm run traffic                 last 28 days
//   npm run traffic -- --days 7
//   npm run traffic -- --json       the numbers only, for other tools
//
// Reads Vercel Web Analytics through the Vercel command line, so it needs no key
// of its own: only `vercel login`. Most page views are automated, so people are
// counted by the real_visit event (src/utils/measure.js), never by page views.

import { execFile } from 'node:child_process'

const args = process.argv.slice(2)
const days = Math.max(1, Number(args[args.indexOf('--days') + 1]) || 28)
const PROJECT = ['--project', 'politalapp', '--scope', 'shoberman2s-projects', '--environment', 'production']
const VIEWS = 'vercel.analytics.page_view.count'
const EVENTS = 'vercel.analytics.event.count'
const PEOPLE = ['-a', 'unique/visitorId']

function read(metric, ...rest) {
  return new Promise((resolve, reject) => {
    execFile('vercel', ['metrics', metric, ...PROJECT, '--since', `${days}d`, '--granularity', '1d', '--json', ...rest], { maxBuffer: 32e6 }, (error, out) => {
      let body
      try { body = JSON.parse(out.slice(out.indexOf('{'))) } catch { return reject(new Error(`${metric}: ${error?.message || 'no answer'}`)) }
      if (body.error) return reject(new Error(`${metric}: ${body.error.message}`))
      const value = (row) => Number(Object.entries(row).find(([k]) => k.startsWith('vercel_'))?.[1]) || 0
      resolve({ total: (body.summary || []).reduce((sum, row) => sum + value(row), 0), rows: (body.summary || []).map((row) => ({ ...row, n: value(row) })) })
    })
  })
}

const only = (name) => ['--filter', `eventName:${name}`]
const [views, browsers, people, events, sources, pages] = await Promise.all([
  read(VIEWS),
  read(VIEWS, ...PEOPLE),
  read(EVENTS, ...PEOPLE, ...only('real_visit')),
  read(EVENTS, '--group-by', 'eventName', '--limit', '50'),
  read(EVENTS, ...PEOPLE, ...only('real_visit'), '--group-by', 'referrerHostname', '--limit', '8'),
  read(VIEWS, '--group-by', 'route', '--limit', '10'),
]).catch((error) => { console.error(error.message); process.exit(1) })

const count = Object.fromEntries(events.rows.map((row) => [row.eventName, row.n]))
const n = (name) => count[name] || 0
const report = {
  days,
  people: people.total,
  pageViews: views.total,
  browsers: browsers.total,
  returnedToLookUp: n('lookup_returned'),
  lookups: n('lookup_first') + n('lookup_returned') + n('lookup_again'),
  lookupsWithoutMatch: n('lookup_no_match'),
  lookupErrors: n('lookup_error'),
  newAccounts: n('signed_up'),
  signIns: n('signed_in'),
  messagesStarted: n('draft_opened'),
  contactPagesOpened: n('contact_page_opened'),
  messagesMarkedSent: n('message_sent_confirmed'),
  recordsShared: n('record_shared'),
  billsShared: n('bill_shared'),
  peopleFrom: Object.fromEntries(sources.rows.map((row) => [row.referrerHostname || 'direct or unknown', row.n])),
  viewsByKind: Object.fromEntries(pages.rows.map((row) => [row.route || '(before kinds were counted)', row.n])),
}

if (args.includes('--json')) console.log(JSON.stringify(report, null, 2))
else {
  const list = (rows) => Object.entries(rows).map(([k, v]) => `  ${String(v).padStart(6)}  ${k}`).join('\n') || '  none yet'
  console.log(`BallotWatch, last ${days} days

Came back in a later week to look up their representatives: ${report.returnedToLookUp}

People: ${report.people}  (each person counts once a day)
Lookups: ${report.lookups}, no match ${report.lookupsWithoutMatch}, failed ${report.lookupErrors}
Accounts: ${report.newAccounts} new, ${report.signIns} sign-ins
Messages to Congress: ${report.messagesStarted} started, ${report.contactPagesOpened} opened the contact page, ${report.messagesMarkedSent} marked as sent
Shared: ${report.recordsShared} records, ${report.billsShared} bills

Where people came from
${list(report.peopleFrom)}

Page views by kind of page, automated ones included: ${report.pageViews} views from ${report.browsers} browsers
${list(report.viewsByKind)}

AI agents are counted separately: npm run agents:report`)
}
