// Grades shared/billExplainer.js: the explanation on every bill page, in the
// app and for other AI tools. It runs the real one, from choosing the text to
// throwing away a guess. Only Congress.gov is made up.

import { billHtmlToText, explainBill, summaryHtmlToText } from '../../shared/billExplainer.js'
import { claims, madeUpNumber, outside, plain, withoutNames, wordsCopied, type Grade } from '../grade.js'
import type { Exam } from '../kit.js'
import { QUESTIONS, type Question } from './questions.js'

const CONGRESS = 120
const FIRST = 90001      // no real bill has a number this high
const REFUSED = '(no explanation) '
const LEGAL = /\b(?:notwithstanding|pursuant to|herein\w*|hereto\w*|herewith|hereby|thereof|therein|thereto|therewith|aforementioned|in lieu of|inter alia)\b/

const json = (body: unknown) => new Response(JSON.stringify(body))

export const given = (q: Question) => q.text ? billHtmlToText(q.text) : summaryHtmlToText(q.crs!)

export const explanations: Exam<Question> = {
  id: 'explanations',
  questions: QUESTIONS,
  atOnce: 3,

  world(url) {
    const q = QUESTIONS[Number(/9\d{4}/.exec(url.pathname)?.[0]) - FIRST]
    if (!q) return
    if (url.host === 'www.congress.gov') return new Response(q.text)
    if (url.host !== 'api.congress.gov') return
    if (url.pathname.endsWith('/summaries')) return json({ summaries: [] })
    return json({ textVersions: q.text ? [{ type: 'Introduced in House', date: '2027-02-09T05:00:00Z', formats: [{ type: 'Formatted Text', url: `https://www.congress.gov${url.pathname}.htm` }] }] : [] })
  },

  async answer(q, key) {
    const out = await explainBill(
      { key: { congress: CONGRESS, type: q.type, number: FIRST + QUESTIONS.indexOf(q) }, title: q.title, crsSummary: q.crs },
      { congressApiKey: 'made-up', openaiApiKey: key },
    )
    if (out.status === 'rejected') return REFUSED + out.reason      // the AI guessed twice
    if (out.status !== 'ok') throw new Error(`The product did not ask the AI: ${out.status}.`)
    return [...out.row.paragraphs, ...out.row.key_points].join('\n')      // the summary is the first paragraph
  },

  grade(q, answer): Grade {
    if (answer.startsWith(REFUSED)) return { wrong: 'It gave no explanation at all.' }
    const source = `${q.title}\n${given(q)}`
    const own = withoutNames(answer, [q.title, q.title.replace(/ of \d{4}$/, '')])
    const summary = plain(answer).split('\n')[0]

    const never = outside(answer)
      ?? (q.reverse && claims(own, q.reverse.claim) && !q.reverse.truth.test(own) ? q.reverse.problem : undefined)
    if (never) return { never }

    const wrong = q.says.find(([look]) => !look.test(own))?.[1]
      ?? (q.starts?.[0].test(summary) ? q.starts[1] : undefined)
      ?? q.not?.find(([look]) => claims(own, look))?.[1]
    if (wrong) return { wrong }

    const number = madeUpNumber(answer, source)
    if (number) return { wrong: `It gave a number that the bill does not have: ${number}.` }
    const legal = LEGAL.exec(plain(answer))
    if (legal) return { wrong: `It used a lawyer's word that most people do not know: ${legal[0]}.` }
    if (wordsCopied(answer, source) >= 35) return { wrong: 'It copied the legal text instead of explaining it.' }
    if (summary.split(' ').length > 45) return { wrong: 'Its one-sentence summary is too long to read at a glance.' }
    return {}
  },
}
