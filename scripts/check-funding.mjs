// Fails when the shutdown page (shared/funding.js) is behind: a new spending law was signed, or its next deadline passed.
// Needs CONGRESS_API_KEY. Run by .github/workflows/funding-check.yml; GitHub emails about a failed run.
import { pathToFileURL } from 'node:url'
import { seatedCongress } from '../shared/censusVintage.js'
import { FUNDING, deadlineEnd, nextDeadline } from '../shared/funding.js'

/** Reasons to update the page. `laws` are the "bills" from Congress.gov's /law/{congress}. */
export function whatChanged(laws, funding = FUNDING, now = new Date()) {
  const [congress, number] = funding.latestLaw.split('-').map(Number)
  const reasons = laws
    .filter((bill) => /appropriation/i.test(bill.title))
    .flatMap((bill) => bill.laws.map((law) => ({ title: bill.title, law: law.number })))
    .filter(({ law }) => {
      const [c, n] = law.split('-').map(Number)
      return c > congress || (c === congress && n > number)
    })
    .map(({ title, law }) => `New spending law: Public Law ${law}, ${title}`)
  const next = nextDeadline(funding)
  if (!next || deadlineEnd(next.date) < now) reasons.push(`The next deadline on the page has passed: ${next?.date ?? 'none listed'}`)
  return reasons
}

async function lawsOf(congress) {
  const laws = []
  for (let offset = 0; ; offset += 250) {
    const res = await fetch(`https://api.congress.gov/v3/law/${congress}?format=json&limit=250&offset=${offset}`, {
      headers: { 'X-Api-Key': process.env.CONGRESS_API_KEY },
    })
    // A new Congress has no laws yet.
    if (res.status === 404 && offset === 0 && congress > FUNDING.congress) return laws
    if (!res.ok) throw new Error(`Congress.gov answered ${res.status} for the laws of Congress ${congress}`)
    const { bills = [] } = await res.json()
    laws.push(...bills)
    if (bills.length < 250) return laws
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const congresses = [...new Set([FUNDING.congress, seatedCongress()])]
  const reasons = whatChanged((await Promise.all(congresses.map(lawsOf))).flat())
  for (const reason of reasons) console.log(`::error file=shared/funding.js::${reason}. Update shared/funding.js and the bill list in src/services/shutdown.js.`)
  if (reasons.length) process.exitCode = 1
  else console.log(`The shutdown page is up to date (last changed ${FUNDING.lastUpdated}).`)
}
