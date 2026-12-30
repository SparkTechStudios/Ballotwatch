// Runs one test set: the product's own code asks the product's own AI, plain
// code grades the answers, and one result comes out. While it runs, OpenAI is
// the only address that can be reached. The set makes up every other reply, so
// no Congress.gov and no reader is ever touched.

import { readFileSync, writeFileSync } from 'node:fs'
import type { Grade } from './grade.js'

export interface Exam<Q extends { asks: string }> {
  id: string                                                    // its entry in evals/studio.json
  questions: Q[]
  atOnce: number                                                // how many are asked at the same time
  world(url: URL, init?: RequestInit): Response | undefined     // what the product's code gets from everybody but OpenAI
  answer(q: Q, key: string): Promise<string>                    // the product's own code, and the words a reader would see
  grade(q: Q, answer: string): Grade
}

export interface Result { right: number; of: number; wrong: string[]; never: string[]; usd: number }

/** Dollars for a million tokens in and out: developers.openai.com/api/docs/pricing, read on December 25, 2026. */
export const PRICES: Record<string, { in: number; out: number }> = {
  'gpt-5.4-mini': { in: 0.75, out: 4.5 },
}

export const listed = () => JSON.parse(readFileSync(new URL('./studio.json', import.meta.url), 'utf8')).sets as
  { id: string; name: string; about: string; run: string[]; cases: number; bar: number; asks_ai: boolean; keys: string[]; usd: number; watch: string[] }[]

/** Throws when even one question could not be asked. That is a broken test, never a wrong answer. */
export async function score<Q extends { asks: string }>(exam: Exam<Q>, key: string, openai: typeof fetch = globalThis.fetch, pause = 2000) {
  const most = listed().find((s) => s.id === exam.id)!.usd
  const graded = new Map<Q, { answer: string; grade: Grade }>()
  const waiting = [...exam.questions]
  const real = globalThis.fetch
  let usd = 0
  let stop: string | undefined      // why nothing more can be asked

  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.origin !== 'https://api.openai.com') {
      const reply = exam.world(url, init)
      if (!reply) stop ??= `The product wanted something from ${url.host}. A test may only reach the AI.`
      return reply ?? Response.error()
    }
    const { model, messages, max_completion_tokens } = JSON.parse(String(init?.body))
    const price = PRICES[model] ?? { in: 0, out: 0 }
    if (!PRICES[model]) stop ??= `There is no price for ${model}. Add it to evals/kit.ts and check usd in evals/studio.json.`
    // English has more than 3 characters a token, and no answer is longer than the product allows.
    const atMost = (JSON.stringify(messages).length / 3 * price.in + (max_completion_tokens ?? 128_000) * price.out) / 1e6
    if (usd + atMost > most) stop ??= `The next answer could take the cost over the ${most} dollars in evals/studio.json, so it stopped.`
    if (stop) return Response.error()
    usd += atMost      // set aside until the real cost is known
    // The product writes errors to its log, and they can quote the key. So it only gets a number.
    const reply = await openai(input, { ...init, redirect: 'error' }).catch(() => new Response('', { status: 502 }))
    const body = await reply.json().catch(() => undefined)
    if ([401, 403, 404].includes(reply.status)) stop ??= `OpenAI refused with error ${reply.status}.`
    if (reply.status >= 400 && reply.status < 500) usd -= atMost      // refused, so free. After any other error the answer may have been written
    const said = body?.choices?.[0]?.message
    if (!reply.ok || typeof (said?.content ?? said?.refusal) !== 'string') return new Response('{}', { status: reply.ok ? 502 : reply.status })
    const { prompt_tokens: read, completion_tokens: written } = body.usage ?? {}
    if (Number.isInteger(read) && Number.isInteger(written)) usd += (read * price.in + written * price.out) / 1e6 - atMost
    return new Response(JSON.stringify(body))
  }

  const ask = async (q: Q): Promise<string> => {
    for (let tries = 1; ; tries++) {
      try {
        return await exam.answer(q, key)
      } catch (err) {
        if (tries === 3) stop ??= `The AI could not be asked: ${(err as Error).message}`
        if (stop) throw err
        await new Promise((done) => setTimeout(done, tries * pause))
      }
    }
  }
  const worker = async () => {
    for (let q = waiting.shift(); q && !stop; q = waiting.shift()) {
      const answer = await ask(q)
      graded.set(q, { answer, grade: exam.grade(q, answer) })
    }
  }
  try {
    await Promise.allSettled(Array.from({ length: exam.atOnce }, worker))      // all of them, so nobody asks on after the real network is back
  } finally {
    globalThis.fetch = real
  }
  if (stop || graded.size < exam.questions.length) throw new Error(stop ?? 'Not every question was answered.')

  const rows = exam.questions.map((q) => ({ q, ...graded.get(q)! }))
  const lines = (kind: keyof Grade) => rows.filter((r) => r.grade[kind]).map((r) => `${r.q.asks} ${r.grade[kind]}`.slice(0, 199))
  const never = lines('never').slice(0, 20)
  const wrong = lines('wrong').slice(0, 20)
  const right = rows.filter((r) => !r.grade.wrong && !r.grade.never).length
  const result: Result = { right, of: rows.length, wrong, never, usd: Number(usd.toFixed(4)) }
  return { result, rows }
}

/** What the command does: a readable report on the screen, and the result in STUDIO_EVAL_OUT. Whoever asks for that file
 *  reads the score there, and an error only means that there is none. Without the file a failed set ends with an error. */
export async function main<Q extends { asks: string }>(exam: Exam<Q>) {
  try {
    const key = process.env.OPENAI_API_KEY?.trim()
    if (!key) throw new Error('OPENAI_API_KEY is not set, so the AI cannot be asked.')
    const { result, rows } = await score(exam, key)
    for (const { q, answer, grade } of rows) {
      const problem = grade.never ?? grade.wrong
      console.log(problem ? `\nWRONG  ${q.asks} ${problem}\n       ${answer.replaceAll('\n', '\n       ')}\n` : `right  ${q.asks}`)
    }
    const { bar } = listed().find((s) => s.id === exam.id)!
    const passed = result.right / result.of >= bar && !result.never.length
    console.log(`\n${passed ? 'PASSED' : 'FAILED'}  ${result.right} of ${result.of} right for $${result.usd}. The pass mark is ${bar * 100}%.${result.never.length ? ` ${result.never.length} went wrong that never may.` : ''}`)
    if (process.env.STUDIO_EVAL_OUT) writeFileSync(process.env.STUDIO_EVAL_OUT, JSON.stringify(result))
    else if (!passed) process.exitCode = 1
  } catch (err) {
    console.error(`No score. ${(err as Error).message}`)
    process.exitCode = 1
  }
}
