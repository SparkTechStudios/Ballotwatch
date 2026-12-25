// Fails when the shutdown page (shared/funding.js) is behind: a new spending law was signed, or its next deadline passed.
// Needs CONGRESS_API_KEY. Run by .github/workflows/funding-check.yml; GitHub emails about a failed run.
import { pathToFileURL } from 'node:url'
import { seatedCongress } from '../shared/censusVintage.js'
import { FUNDING, deadlineEnd, nextDeadline } from '../shared/funding.js'

// Spending laws say so in one of their titles, though not always in the one Congress.gov lists: the stopgap of December
// 2024 is listed as "American Relief Act, 2025".
const SPENDING = /appropriations act|continuing appropriations|making .*appropriations/i

const newer = (a, b) => {
  const [[c, n], [d, m]] = [a, b].map((law) => law.split('-').map(Number))
  return c > d || (c === d && n > m)
}

/** Reasons to update the page. `laws` are the laws newer than the page: { law: '119-170', titles: [...] }. */
export function whatChanged(laws, funding = FUNDING, now = new Date()) {
  const reasons = laws
    .filter(({ titles }) => titles.some((title) => SPENDING.test(title)))
    .map(({ law, titles }) => `New spending law: Public Law ${law}, ${titles[0]}`)
  const next = nextDeadline(funding)
  if (!next || deadlineEnd(next.date) <= now) reasons.push(`The next deadline on the page has passed: ${next?.date ?? 'none listed'}`)
  return reasons
}

const get = (path) => fetch(`https://api.congress.gov/v3/${path}${path.includes('?') ? '&' : '?'}format=json&limit=250`, {
  headers: { 'X-Api-Key': process.env.CONGRESS_API_KEY },
})

/** Laws of a Congress that are newer than the page, with every title they have. */
async function newLaws(congress) {
  const laws = []
  for (let offset = 0; ; offset += 250) {
    const res = await get(`law/${congress}?offset=${offset}`)
    // A new Congress has no laws yet.
    if (res.status === 404 && offset === 0 && congress > FUNDING.congress) return laws
    if (!res.ok) throw new Error(`Congress.gov answered ${res.status} for the laws of Congress ${congress}`)
    const { bills = [] } = await res.json()
    for (const bill of bills) {
      const law = bill.laws.map(({ number }) => number).find((number) => newer(number, FUNDING.latestLaw))
      if (!law) continue
      const answer = await get(`bill/${bill.congress}/${bill.type.toLowerCase()}/${bill.number}/titles`)
      if (!answer.ok) throw new Error(`Congress.gov answered ${answer.status} for the titles of Public Law ${law}`)
      const { titles } = await answer.json()
      laws.push({ law, titles: [bill.title, ...titles.map(({ title }) => title)] })
    }
    if (bills.length < 250) return laws
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const congresses = [...new Set([FUNDING.congress, seatedCongress()])]
  const laws = (await Promise.all(congresses.map(newLaws))).flat()
  const reasons = whatChanged(laws)
  for (const reason of reasons) console.log(`::error file=shared/funding.js::${reason}. Update shared/funding.js and the bill list in src/services/shutdown.js.`)
  if (reasons.length) process.exitCode = 1
  else console.log(`The shutdown page is up to date (last changed ${FUNDING.lastUpdated}; ${laws.length} newer laws, none about spending).`)
}
