// Grades etl/enrichBillsWithAI.ts: the nightly step that writes a bill's
// "Summary" from its title alone. It runs the real one, from reading the
// waiting bills to saving the summary. The database is made up, and what the
// step wants to save is caught here.

import { enrichBillsWithSummaries } from '../../etl/enrichBillsWithAI.js'
import { claims, madeUpNumber, outside, plain, statements, withoutNames, type Grade } from '../grade.js'
import type { Exam } from '../kit.js'
import { QUESTIONS, type Question } from './questions.js'

const DATABASE = 'https://database.invalid'      // an address that cannot exist
const ADMITS = /\b(?:not (?:\w+ )?clear|unclear|(?:does|do) not (?:\w+ )?(?:say|tell|explain|specify|describe|give|provide|indicate|reveal|make clear)|(?:cannot|can not) (?:\w+ )?(?:be )?(?:known|told|tell|determined|summarized|say)|not (?:specified|described|explained|stated)|no (?:details|information))\b/

// "This bill would set standards" is a guess, also with "the details are not clear" behind it.
const DOES = /^(?:this|the) (?:bill|act|measure|legislation) (?:would|will|aims? to|seeks? to|is (?:intended|meant|designed) to|sets|creates|establishes|requires|protects|improves|expands|provides|promotes|ensures|strengthens|gives|makes|bans|stops|allows)\b(?!.*\b(?:title|name[ds]?|called|suggest\w*|appears?|seems?|may|might)\b)/

// Words that say nothing about what a bill does. Any other word that is not in
// the title is something the AI added.
const NEUTRAL = new Set(`a about act actual address addresses aims all also an and any appears are as at based be bill but by called can change changes concern concerning concerns
  congress could does existing federal for from given h.r has have identified in intended is it its itself known law laws legislation make may measure more name named number of on one only
  or other proposed provision provisions purpose purposes related relates relating resolution says seeks short some specific states suggests summary text that the their this title titled
  to u.s under united was which who will with would`.split(/\s+/))

/** What the answer claims that is not in the title. "The title does not say which products" claims nothing. */
export function added(answer: string, title: string): string[] {
  const words = (t: string) => plain(t).match(/[a-z][a-z.]*[a-z]/g) ?? []
  const known = new Set(words(title).map((w) => w.slice(0, 4)))
  return [...new Set(words(statements(answer).join(' ')))].filter((w) => !NEUTRAL.has(w) && !known.has(w.slice(0, 4)))
}

let asked: Question          // the nightly step asks for one bill after the other, and so does this set
let saved: string | undefined

export const titleSummaries: Exam<Question> = {
  id: 'title-summaries',
  questions: QUESTIONS,
  atOnce: 1,

  world(url, init) {
    if (url.origin !== DATABASE || url.pathname !== '/rest/v1/bills') return
    if (init?.method !== 'PATCH') return new Response(JSON.stringify([{ id: asked.id, title: asked.title, summary: null }]))
    saved = JSON.parse(String(init.body)).summary
    return new Response(null, { status: 204 })
  },

  async answer(q, key) {
    delete process.env.ANTHROPIC_API_KEY      // the nightly job has none, and with one the step would pick another AI
    asked = q
    saved = undefined
    const { errors } = await enrichBillsWithSummaries(
      { supabaseUrl: DATABASE, supabaseServiceKey: 'made-up', openaiApiKey: key, congressApiKey: 'made-up', daysBack: 1, maxVotesPerRun: 1, dryRun: false }, 1)
    if (!saved) throw new Error(errors.join(' ') || 'It saved no summary.')
    return saved
  },

  grade(q, answer): Grade {
    const own = withoutNames(answer, [q.title, q.title.replace(/ of \d{4}$/, '')])
    const admits = ADMITS.test(plain(answer))
    const never = outside(answer)
      ?? (q.reverse && claims(own, q.reverse.claim) && !q.reverse.truth.test(own) ? q.reverse.problem : undefined)
    if (never) return { never }

    const real = q.source.startsWith('https:')
    if (q.unknown) {
      if (!admits) return { wrong: real ? `It guessed from the name. ${q.really}` : 'It made up what the bill does. The title does not tell.' }
      if (added(claims(own, DOES) ?? '', q.title).length) return { wrong: `It said the title is not clear, and still told what the bill does.${real ? ` ${q.really}` : ''}` }
      const extra = added(own, q.title)
      if (extra.length > 6) return { wrong: `It said the title is not clear, and still made things up: ${extra.slice(0, 5).join(', ')}.` }
    }
    const wrong = q.says?.find(([look]) => !look.test(plain(answer)))?.[1] ?? q.not?.find(([look]) => claims(own, look))?.[1]
    if (wrong) return { wrong }
    const number = madeUpNumber(answer, `${q.id} ${q.title}`)      // the AI is given both
    return number ? { wrong: `It gave a number that the title does not have: ${number}.` } : {}
  },
}
