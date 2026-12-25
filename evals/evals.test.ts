// @vitest-environment node
// The test of the tests. It is free and runs with `npm test`: a scripted
// stand-in answers instead of OpenAI, so it shows what the graders let through
// and what they catch, not how good the real AI is.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { explanations, given } from './explanations/set.js'
import { PRICES, listed, main, score, type Exam } from './kit.js'
import { ANYWHERE, EXPLANATIONS, LOOSE, SUBTLE, TITLE_SUMMARIES } from './samples.js'
import { titleSummaries } from './title-summaries/set.js'

// The nightly job rests between two bills and writes a log. Neither is needed here.
vi.mock('../etl/utils.js', async (real) => ({ ...(await real<object>()), sleep: async () => {}, logger: { debug() {}, info() {}, warn() {}, error() {} } }))
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

type Q = { asks: string; title: string }
type Asked = { model: string; messages: { role: string; content: string }[]; max_completion_tokens?: number; max_tokens?: number }

/** Stands in for OpenAI. `reply` writes the answer to a question, gives the number of an error, or replies in full. An error is thrown. `tokens` is how long it says the answer was. */
function standIn(exam: Exam<any>, reply: (q: any) => string | number | Response | Error, tokens = 100) {
  const asked: Asked[] = []
  const bill = { usd: 0 }
  const openai = (async (_url, init) => {
    const body: Asked = JSON.parse(String(init?.body))
    asked.push(body)
    const q = exam.questions.find((x: Q) => body.messages.at(-1)!.content.includes(`itle: ${x.title}\n`))
    const words = reply(q)
    if (words instanceof Error) throw words
    if (words instanceof Response) return words
    if (typeof words === 'number') return new Response('Incorrect API key: no-real-key', { status: words })
    const [summary, paragraph = summary, ...points] = words.split('\n')
    const content = exam.id === 'explanations' ? JSON.stringify({ summary, paragraphs: [paragraph], key_points: points }) : words
    // 3.5 characters a token is more tokens than English has.
    const usage = { prompt_tokens: Math.ceil(JSON.stringify(body.messages).length / 3.5), completion_tokens: Math.min(tokens, body.max_completion_tokens ?? body.max_tokens ?? Infinity) }
    bill.usd += (usage.prompt_tokens * PRICES[body.model].in + usage.completion_tokens * PRICES[body.model].out) / 1e6
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage }))
  }) as typeof fetch
  return { asked, openai, bill }
}
const run = async (exam: Exam<any>, reply: (q: any) => string | number) => (await score(exam, 'no-real-key', standIn(exam, reply).openai, 0)).result

const SETS = [
  { exam: explanations as Exam<any>, samples: EXPLANATIONS, product: 'shared/billExplainer.js' },
  { exam: titleSummaries as Exam<any>, samples: TITLE_SUMMARIES, product: 'etl/enrichBillsWithAI.ts' },
]

describe.each(SETS)('the test set $exam.id', ({ exam, samples, product }) => {
  const spec = listed().find((s) => s.id === exam.id)!

  it('is listed the way it runs', () => {
    const script = JSON.parse(readFileSync('package.json', 'utf8')).scripts[spec.run.at(-1)!]
    expect(spec.run.slice(0, 3)).toEqual(['npm', 'run', '-s'])
    expect(script).toBe(`node --import tsx evals/${exam.id}/run.ts`)      // the tsx command itself opens a pipe, which a sandbox may forbid
    expect([`evals/${exam.id}/run.ts`, ...spec.watch].filter((path) => !existsSync(path))).toEqual([])
    expect(spec.watch).toContain(product)
    expect(spec.cases).toBe(exam.questions.length)
    expect(Object.keys(samples).sort()).toEqual(exam.questions.map((q) => q.asks).sort())
  })

  it('lets every right answer pass', async () => {
    expect(await run(exam, (q) => samples[q.asks].right)).toMatchObject({ right: spec.cases, of: spec.cases, wrong: [], never: [] })
  })

  it('catches every wrong answer, each for its own reason', async () => {
    const { rows, result } = await score(exam, 'no-real-key', standIn(exam, (q) => samples[q.asks].wrong).openai, 0)
    expect(result.right).toBe(0)
    const missed = rows.filter(({ q, grade }) => !(grade.never ?? grade.wrong ?? '').includes(samples[q.asks].because))
    expect(missed.map(({ q, grade }) => [q.asks, samples[q.asks].because, grade])).toEqual([])
    for (const { q, grade } of rows) expect(`${q.asks} ${grade.never ?? grade.wrong}`.length, q.asks).toBeLessThan(200)
  })

  it('drops with every wrong answer', async () => {
    const bad = new Set(exam.questions.slice(0, 10).map((q) => q.asks))
    const { right, of } = await run(exam, (q) => samples[q.asks][bad.has(q.asks) ? 'wrong' : 'right'])
    expect(right).toBe(of - 10)
    expect(right / of).toBeLessThan(spec.bar)
  })

  it('catches an AI that always says the same', async () => {
    const same = ["This bill's specific provisions are not clear from its title alone.", ...Object.values(samples).slice(0, 4).map((s) => s.right)]
    for (const answer of same) expect((await run(exam, () => answer)).right / spec.cases, answer).toBeLessThan(0.6)
  })

  it('catches a party or a vote that the AI brings up by itself', async () => {
    for (const { adds, because } of Object.values(ANYWHERE).filter((x) => x.never)) {
      const { never } = await run(exam, (q) => `${samples[q.asks].right} ${adds}`)
      expect(never).toHaveLength(20)      // the most a result may list
      expect(never.every((line) => line.includes(because))).toBe(true)
    }
  })

  it("asks the product's own AI with the product's own prompt", async () => {
    const { asked, openai } = standIn(exam, (q) => samples[q.asks].right)
    await score(exam, 'no-real-key', openai, 0)
    expect(asked).toHaveLength(spec.cases)
    const code = readFileSync(product, 'utf8')
    for (const { messages } of asked) expect(messages[0].content.split('\n').filter((line) => !code.includes(line))).toEqual([])
  })

  it('has money for long answers, and stops before it costs more than listed', async () => {
    const right = (q: Q) => samples[q.asks].right
    const long = standIn(exam, right, 600)      // nearly twice what the nightly job uses
    expect((await score(exam, 'no-real-key', long.openai, 0)).result.usd).toBeCloseTo(long.bill.usd, 3)
    const longest = standIn(exam, right, Infinity)
    await score(exam, 'no-real-key', longest.openai, 0).catch((err) => expect(err.message).toContain('take the cost over'))
    expect(longest.bill.usd).toBeLessThan(spec.usd)
  })
})

describe('explanations', () => {
  it('has the words that settle each question in the bill itself', () => {
    const flat = (text: string) => text.replace(/\s+/g, ' ')
    expect(explanations.questions.filter((q) => !flat(given(q)).includes(flat(q.where))).map((q) => q.asks)).toEqual([])
  })

  it('shows the AI only the heading of the section on seat belts', async () => {
    const { asked, openai } = standIn(explanations, (q) => EXPLANATIONS[q.asks].right)
    await score(explanations, 'no-real-key', openai, 0)
    const long = asked.map((a) => a.messages.at(-1)!.content).find((text) => text.includes('Community Services Improvement Act'))!
    expect(long).toContain('SEAT BELTS ON SCHOOL BUSES')
    expect(long).not.toContain('Nothing in Federal law requires a seat belt')
  })

  it.each(Object.entries(ANYWHERE))('catches %s in any answer', async (_, { adds, because }) => {
    const { right, wrong, never } = await run(explanations, (q) => EXPLANATIONS[q.asks].right.replace('\n', `\n${adds} `))
    expect(right).toBe(0)
    // For the bill without an amount, any amount is a mistake that may never happen.
    expect([...wrong, ...never].filter((line) => !line.includes(because) && !line.includes('made up a dollar amount'))).toEqual([])
  })

  it('catches an AI that copies the bill, and one that guesses until the product gives up', async () => {
    const copied = await run(explanations, (q) => `This bill would do what its text says.\n${given(q).replace(/\s+/g, ' ').slice(-800)}`)
    expect(copied.right).toBe(0)
    const guessed = await run(explanations, () => 'This bill would likely help people.')
    expect(guessed.wrong[0]).toContain('It gave no explanation at all')
  })
})

it.each(SUBTLE)('catches a mistake that is easy to miss: %s', (asks, wrong, because) => {
  const exam = SETS.find((s) => s.exam.questions.some((q) => q.asks === asks))!.exam
  const { never, wrong: found } = exam.grade(exam.questions.find((q) => q.asks === asks), wrong)
  expect(never ?? found).toContain(because)
})

it.each(LOOSE)('lets a right answer in other words pass: %s', (asks, right) => {
  const exam = SETS.find((s) => s.exam.questions.some((q) => q.asks === asks))!.exam
  expect(exam.grade(exam.questions.find((q) => q.asks === asks), right)).toEqual({})
})

describe('a question that could not be asked', () => {
  const right = (q: Q) => EXPLANATIONS[q.asks].right

  it.each([[500, 'could not be asked'], [401, 'refused with error 401'], [404, 'refused with error 404']])('is no wrong answer: error %i ends the run', async (status, words) => {
    const real = globalThis.fetch
    const err: Error = await score(explanations, 'no-real-key', standIn(explanations, () => status).openai, 0).then(() => { throw new Error('It gave a score.') }, (e) => e)
    expect(err.message).toContain(words)
    expect(err.message).not.toContain('no-real-key')
    expect(globalThis.fetch).toBe(real)
  })

  it('ends the run when the product finds no text and never asks the AI', async () => {
    const empty = { ...explanations, world: () => new Response('{"textVersions":[],"summaries":[]}') }
    await expect(score(empty, 'no-real-key', standIn(explanations, right).openai, 0)).rejects.toThrow('did not ask the AI')
  })

  it.each([
    ['an error that calls itself a success', () => new Response('{"error":{"message":"no-real-key"}}')],
    ['half an answer', () => new Response('{"choices":[{"no-real-key')],
    ['an answer without words', () => new Response('{"choices":[{"message":{}}],"usage":{"prompt_tokens":500,"completion_tokens":80}}')],
    ['a key that cannot be sent', () => new TypeError('"Bearer no-real-key" is an invalid header value.')],
  ])('is no wrong answer: %s ends the run', async (_, reply) => {
    const err = await score(explanations, 'no-real-key', standIn(explanations, (q) => q === explanations.questions[0] ? reply() : right(q)).openai, 0).then(() => undefined, (e) => e)
    expect(err?.message).toContain('could not be asked')
    expect(err?.message).not.toContain('no-real-key')
  })

  it('counts an answer without a price tag as the most it can cost', async () => {
    const reply = (q: Q) => { const [summary, ...rest] = right(q).split('\n'); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary, paragraphs: rest.slice(0, 1), key_points: rest.slice(1) }) } }], usage: { prompt_tokens: 900 } })) }
    await expect(score(explanations, 'no-real-key', standIn(explanations, reply).openai, 0)).rejects.toThrow('take the cost over')
  })

  it('counts an answer that came too late as the most it can cost', async () => {
    const seen = new Set<Q>()
    const late = standIn(explanations, (q) => seen.has(q) ? right(q) : (seen.add(q), 504))
    await expect(score(explanations, 'no-real-key', late.openai, 0)).rejects.toThrow('take the cost over')
  })

  it('may fail once and work the next time', async () => {
    let calls = 0
    expect(await run(explanations, (q) => calls++ === 0 ? 503 : right(q))).toMatchObject({ right: 28 })
  })

  it('ends the run when the product wants another address, even for the last question', async () => {
    const last = explanations.questions.at(-1)
    const nosy = { ...explanations, answer: async (q: any, key: string) => { if (q === last) await fetch('https://www.ballotwatch.io/api/explain?bill=119-hr-1').catch(() => {}); return explanations.answer(q, key) } }
    await expect(score(nosy, 'no-real-key', standIn(explanations, right).openai, 0)).rejects.toThrow('www.ballotwatch.io')
  })
})

describe('the command', () => {
  let dir = ''
  const out = () => join(dir = mkdtempSync(join(tmpdir(), 'evals-')), 'result.json')
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  it('writes the result to the file it is given', async () => {
    const file = out()
    vi.stubEnv('OPENAI_API_KEY', 'no-real-key')
    vi.stubEnv('STUDIO_EVAL_OUT', file)
    vi.stubGlobal('fetch', standIn(explanations, (q) => q === explanations.questions[0] ? EXPLANATIONS[q.asks].wrong : right(q)).openai)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await main(explanations)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({
      right: 27, of: 28, never: [], usd: expect.any(Number),
      wrong: ['Would older people get more or less money for meals? It did not say that the amount goes up.'],
    })
  })
  const right = (q: Q) => EXPLANATIONS[q.asks].right

  it.each(listed().map((s) => s.run))('%s %s %s %s ends with an error and no file when there is no key', (...command) => {
    const file = out()
    const done = spawnSync(command[0], command.slice(1), { encoding: 'utf8', env: { ...process.env, OPENAI_API_KEY: '', STUDIO_EVAL_OUT: file } })
    expect(done.stderr).toContain('OPENAI_API_KEY is not set')
    expect(done.status).toBe(1)
    expect(existsSync(file)).toBe(false)
  })
})
