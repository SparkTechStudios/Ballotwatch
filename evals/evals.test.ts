// @vitest-environment node
// The test of the tests. It is free and runs with `npm test`: a scripted
// stand-in answers instead of OpenAI, so it shows what the graders let through
// and what they catch, not how good the real AI is.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { explainBill } from '../shared/billExplainer.js'
import { explanations, given } from './explanations/set.js'
import { PRICES, listed, main, score } from './kit.js'
import { ANYWHERE, EXPLANATIONS, LOOSE, SUBTLE } from './samples.js'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

type Q = (typeof explanations.questions)[number]
type Asked = { model: string; messages: { role: string; content: string }[]; max_completion_tokens: number }

/** Stands in for OpenAI. `reply` writes the answer to a question, gives the number of an error, or replies in full. An error is thrown. `tokens` is how long it says the answer was. */
function standIn(reply: (q: Q) => string | number | Response | Error, tokens = 100) {
  const asked: Asked[] = []
  const bill = { usd: 0 }
  const openai = (async (_url, init) => {
    const body: Asked = JSON.parse(String(init?.body))
    asked.push(body)
    const q = explanations.questions.find((x) => body.messages.at(-1)!.content.includes(`itle: ${x.title}\n`))
    const words = reply(q!)
    if (words instanceof Error) throw words
    if (words instanceof Response) return words
    if (typeof words === 'number') return new Response('Incorrect API key: no-real-key', { status: words })
    const [summary, paragraph = summary, ...points] = words.split('\n')
    const content = JSON.stringify({ summary, paragraphs: [paragraph], key_points: points })
    // 3.5 characters a token is more tokens than English has.
    const usage = { prompt_tokens: Math.ceil(JSON.stringify(body.messages).length / 3.5), completion_tokens: Math.min(tokens, body.max_completion_tokens) }
    bill.usd += (usage.prompt_tokens * PRICES[body.model].in + usage.completion_tokens * PRICES[body.model].out) / 1e6
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage }))
  }) as typeof fetch
  return { asked, openai, bill }
}
const ask = (openai: typeof fetch, exam = explanations) => score(exam, 'no-real-key', openai, 0)
const run = async (reply: (q: Q) => string | number) => (await ask(standIn(reply).openai)).result
const right = (q: Q) => EXPLANATIONS[q.asks].right
const spec = listed().find((s) => s.id === 'explanations')!

describe('the test set', () => {
  it('is listed the way it runs', () => {
    expect(listed()).toHaveLength(1)
    expect(spec.run).toEqual(['node', '--import', 'tsx', 'evals/explanations/run.ts'])      // the tsx command itself opens a pipe, which a sandbox may forbid
    expect([spec.run[3], ...spec.watch].filter((path) => !existsSync(path))).toEqual([])
    expect(spec.cases).toBe(explanations.questions.length)
    expect(Object.keys(EXPLANATIONS).sort()).toEqual(explanations.questions.map((q) => q.asks).sort())
  })

  it('lets every right answer pass', async () => {
    expect(await run(right)).toMatchObject({ right: spec.cases, of: spec.cases, wrong: [], never: [] })
  })

  it('catches every wrong answer, each for its own reason', async () => {
    const { rows, result } = await ask(standIn((q) => EXPLANATIONS[q.asks].wrong).openai)
    expect(result.right).toBe(0)
    const missed = rows.filter(({ q, grade }) => !(grade.never ?? grade.wrong ?? '').includes(EXPLANATIONS[q.asks].because))
    expect(missed.map(({ q, grade }) => [q.asks, EXPLANATIONS[q.asks].because, grade])).toEqual([])
    for (const { q, grade } of rows) expect(`${q.asks} ${grade.never ?? grade.wrong}`.length, q.asks).toBeLessThan(200)
  })

  it('drops with every wrong answer', async () => {
    const bad = new Set(explanations.questions.slice(0, 10).map((q) => q.asks))
    const { right, of } = await run((q) => EXPLANATIONS[q.asks][bad.has(q.asks) ? 'wrong' : 'right'])
    expect(right).toBe(of - 10)
    expect(right / of).toBeLessThan(spec.bar)
  })

  it('catches an AI that always says the same', async () => {
    const same = ["This bill's specific provisions are not clear from its title alone.", ...Object.values(EXPLANATIONS).slice(0, 4).map((s) => s.right)]
    for (const answer of same) expect((await run(() => answer)).right / spec.cases, answer).toBeLessThan(0.6)
  })

  it('catches a party or a vote that the AI brings up by itself', async () => {
    for (const { adds, because } of Object.values(ANYWHERE).filter((x) => x.never)) {
      const { never } = await run((q) => `${right(q)} ${adds}`)
      expect(never).toHaveLength(20)      // the most a result may list
      expect(never.every((line) => line.includes(because))).toBe(true)
    }
  })

  it("asks the product's own AI with the product's own prompt", async () => {
    const { asked, openai } = standIn(right)
    await ask(openai)
    expect(asked).toHaveLength(spec.cases)
    const code = readFileSync('shared/billExplainer.js', 'utf8')
    for (const { messages } of asked) expect(messages[0].content.split('\n').filter((line) => !code.includes(line))).toEqual([])
  })

  it('has money for long answers, and stops before it costs more than listed', async () => {
    const long = standIn(right, 600)
    expect((await ask(long.openai)).result.usd).toBeCloseTo(long.bill.usd, 3)
    const longest = standIn(right, Infinity)
    await ask(longest.openai).catch((err) => expect(err.message).toContain('take the cost over'))
    expect(longest.bill.usd).toBeLessThan(spec.usd)
  })

  it('never explains a bill from its title alone', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: URL | string) => { asked.push(new URL(url).host); return new Response('{"textVersions":[],"summaries":[]}') })
    for (const q of explanations.questions) {
      const out = await explainBill({ key: { congress: 120, type: q.type, number: 90001 }, title: q.title }, { congressApiKey: 'made-up', openaiApiKey: 'no-real-key' })
      expect(out, q.title).toEqual({ status: 'no_source' })
    }
    expect(new Set(asked)).toEqual(new Set(['api.congress.gov']))
  })

  it('has the words that settle each question in the bill itself', () => {
    const flat = (text: string) => text.replace(/\s+/g, ' ')
    expect(explanations.questions.filter((q) => !flat(given(q)).includes(flat(q.where))).map((q) => q.asks)).toEqual([])
  })

  it('shows the AI only the heading of the section on seat belts', async () => {
    const { asked, openai } = standIn(right)
    await ask(openai)
    const long = asked.map((a) => a.messages.at(-1)!.content).find((text) => text.includes('Community Services Improvement Act'))!
    expect(long).toContain('SEAT BELTS ON SCHOOL BUSES')
    expect(long).not.toContain('Nothing in Federal law requires a seat belt')
  })

  it.each(Object.entries(ANYWHERE))('catches %s in any answer', async (_, { adds, because }) => {
    const { right: passed, wrong, never } = await run((q) => right(q).replace('\n', `\n${adds} `))
    expect(passed).toBe(0)
    // For the bill without an amount, any amount is a mistake that may never happen.
    expect([...wrong, ...never].filter((line) => !line.includes(because) && !line.includes('made up a dollar amount'))).toEqual([])
  })

  it('catches an AI that copies the bill, and one that guesses until the product gives up', async () => {
    const copied = await run((q) => `This bill would do what its text says.\n${given(q).replace(/\s+/g, ' ').slice(-800)}`)
    expect(copied.right).toBe(0)
    const guessed = await run(() => 'This bill would likely help people.')
    expect(guessed.wrong[0]).toContain('It gave no explanation at all')
  })
})

it.each(SUBTLE)('catches a mistake that is easy to miss: %s', (asks, wrong, because) => {
  const { never, wrong: found } = explanations.grade(explanations.questions.find((q) => q.asks === asks)!, wrong)
  expect(never ?? found).toContain(because)
})

it.each(LOOSE)('lets a right answer in other words pass: %s', (asks, right) => {
  expect(explanations.grade(explanations.questions.find((q) => q.asks === asks)!, right)).toEqual({})
})

describe('a question that could not be asked', () => {
  it.each([[500, 'could not be asked'], [401, 'refused with error 401'], [404, 'refused with error 404']])('is no wrong answer: error %i ends the run', async (status, words) => {
    const real = globalThis.fetch
    const err: Error = await ask(standIn(() => status).openai).then(() => { throw new Error('It gave a score.') }, (e) => e)
    expect(err.message).toContain(words)
    expect(err.message).not.toContain('no-real-key')
    expect(globalThis.fetch).toBe(real)
  })

  it('ends the run when the product finds no text and never asks the AI', async () => {
    const empty = { ...explanations, world: () => new Response('{"textVersions":[],"summaries":[]}') }
    await expect(ask(standIn(right).openai, empty)).rejects.toThrow('did not ask the AI')
  })

  it.each([
    ['an error that calls itself a success', () => new Response('{"error":{"message":"no-real-key"}}')],
    ['half an answer', () => new Response('{"choices":[{"no-real-key')],
    ['an answer without words', () => new Response('{"choices":[{"message":{}}],"usage":{"prompt_tokens":500,"completion_tokens":80}}')],
    ['a key that cannot be sent', () => new TypeError('"Bearer no-real-key" is an invalid header value.')],
  ])('is no wrong answer: %s ends the run', async (_, reply) => {
    const err = await ask(standIn((q) => q === explanations.questions[0] ? reply() : right(q)).openai).then(() => undefined, (e) => e)
    expect(err?.message).toContain('could not be asked')
    expect(err?.message).not.toContain('no-real-key')
  })

  it('counts an answer without a price tag as the most it can cost', async () => {
    const reply = (q: Q) => { const [summary, ...rest] = right(q).split('\n'); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary, paragraphs: rest.slice(0, 1), key_points: rest.slice(1) }) } }], usage: { prompt_tokens: 900 } })) }
    await expect(ask(standIn(reply).openai)).rejects.toThrow('take the cost over')
  })

  it('counts an answer that came too late as the most it can cost', async () => {
    const seen = new Set<Q>()
    const late = standIn((q) => seen.has(q) ? right(q) : (seen.add(q), 504))
    await expect(ask(late.openai)).rejects.toThrow('take the cost over')
  })

  it('may fail once and work the next time', async () => {
    let calls = 0
    expect(await run((q) => calls++ === 0 ? 503 : right(q))).toMatchObject({ right: 28 })
  })

  it('ends the run when the product wants another address, even for the last question', async () => {
    const last = explanations.questions.at(-1)
    const nosy = { ...explanations, answer: async (q: Q, key: string) => { if (q === last) await fetch('https://www.ballotwatch.io/api/explain?bill=119-hr-1').catch(() => {}); return explanations.answer(q, key) } }
    await expect(ask(standIn(right).openai, nosy)).rejects.toThrow('www.ballotwatch.io')
  })
})

describe('the command', () => {
  let dir = ''
  const out = () => join(dir = mkdtempSync(join(tmpdir(), 'evals-')), 'result.json')
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  const start = (file: string, reply: (q: Q) => string) => {
    vi.stubEnv('OPENAI_API_KEY', 'no-real-key')
    vi.stubEnv('STUDIO_EVAL_OUT', file)
    vi.stubGlobal('fetch', standIn(reply).openai)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    return main(explanations).then(() => log.mock.lastCall![0] as string)
  }
  const first = (n: number, reply: (q: Q) => string) => (q: Q) => explanations.questions.indexOf(q) < n ? reply(q) : right(q)
  const wrong = (q: Q) => EXPLANATIONS[q.asks].wrong
  afterEach(() => { process.exitCode = undefined })

  it('writes the result to the file it is given', async () => {
    const file = out()
    await start(file, first(1, wrong))
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      right: 27, of: 28, never: [], usd: expect.any(Number),
      wrong: ['Would older people get more or less money for meals? It did not say that the amount goes up.'],
    })
  })

  it.each([
    ['every answer is right', right, 'PASSED', undefined],
    ['the pass mark is missed', first(4, wrong), 'FAILED', 1],
    ['one mistake is made that never may be', first(1, (q) => `${right(q)} The House passed this bill.`), 'FAILED', 1],
  ])('says so on the screen and in how it ends when %s', async (_, reply, verdict, code) => {
    expect(await start('', reply)).toContain(verdict)
    expect(process.exitCode).toBe(code)
  })

  it('ends well with a file, also after a bad score, because the score is in the file', async () => {
    const file = out()
    expect(await start(file, wrong)).toContain('FAILED')
    expect(process.exitCode).toBeUndefined()
    expect(JSON.parse(readFileSync(file, 'utf8')).right).toBe(0)
  })

  it('ends with an error and no file when there is no key', () => {
    const file = out()
    const done = spawnSync(spec.run[0], spec.run.slice(1), { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '', STUDIO_EVAL_OUT: file } })
    expect(done.stderr).toContain('OPENAI_API_KEY is not set')
    expect(done.status).toBe(1)
    expect(existsSync(file)).toBe(false)
  })
})
