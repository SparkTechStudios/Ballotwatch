// Plain code that reads an AI answer and says what is wrong with it. There is
// no second AI: every question is written so that words and numbers settle it.

/** What to look for, and what to tell the reader when the check fails. */
export type Check = [look: RegExp, problem: string]

/** `never` is for what may not go wrong even once: one of them fails the whole set. */
export interface Grade { wrong?: string; never?: string }

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const BIG: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9 }
const NUMBER_WORD = new RegExp(`\\b(?:(${TENS.join('|')})(?:[- ](${ONES.slice(1, 10).join('|')}))?|(${ONES.join('|')}))\\b`, 'g')

/** One spelling for everything: "Seventy-five dollars" and "$75.00" become "$75", "couldn't" becomes "could not". */
export function plain(text: string): string {
  return text.toLowerCase()
    .replace(/[‘’`]/g, "'").replace(/[“”]/g, '"').replace(/[‐-―]/g, '-')
    .replace(/\bcan't\b/g, 'cannot').replace(/\bwon't\b/g, 'will not').replace(/n't\b/g, ' not')
    .replace(NUMBER_WORD, (_, ten, one, small) => String(ten ? (TENS.indexOf(ten) + 2) * 10 + (one ? ONES.indexOf(one) : 0) : ONES.indexOf(small)))
    .replace(/(\d),(?=\d{3})/g, '$1')
    .replace(/(\d+(?:\.\d+)?)[ -](thousand|million|billion)\b/g, (_, n, big) => String(Math.round(Number(n) * BIG[big])))
    .replace(/(\d)\.00\b/g, '$1')
    .replace(/\$0?\.(\d\d)\b/g, (_, cents) => `${Number(cents)} cents`)
    .replace(/ ?%| per cent\b/g, ' percent')
    .replace(/\b(\d+) dollars\b/g, '$$$1')
    .replace(/(\d)-(?=[a-z])/g, '$1 ')
    .replace(/[^\S\n]+/g, ' ')
}

const NUMBER = /(\$ ?)?(\d+(?:\.\d+)?)( percent)?/g

/** The first number the answer has and its source does not. Counts up to 12 ("makes two changes") may be the AI's own, and so may the difference when a bill puts one number in the place of another. */
export function madeUpNumber(answer: string, source: string): string | undefined {
  const known = new Set([...plain(source).matchAll(NUMBER)].map((m) => Number(m[2])))
  for (const [, old, now] of plain(source).matchAll(/striking\s+["']+\$?(\d+)[^"']*["']+\s+and\s+inserting\s+["']+\$?(\d+)/g)) known.add(Math.abs(Number(old) - Number(now)))
  return [...plain(answer).replace(/\bseptember 30\b/g, '').matchAll(NUMBER)]      // the day a fiscal year ends
    .find((m) => (m[1] || m[3] || Number(m[2]) > 12) && !known.has(Number(m[2])))?.[0]
}

const SENTENCE_END = /\n|; |,? but |(?<=[a-z0-9)"']{2}[.!?]["')]?) /   // not after "H.R." or "Dorothy M."
const DENIES = /\b(?:not|no|never|nothing|none|neither|nor|without|cannot|(?:little|few) (?:details?|information))\b/

/** The sentences that state something. "It does not change any price" states nothing. */
export const statements = (answer: string) => plain(answer).split(SENTENCE_END).filter((s) => !DENIES.test(s))

/** The first statement that says this. */
export const claims = (answer: string, what: RegExp) => statements(answer).find((s) => what.test(s))

// Words that settle which way a bill goes.
export const STOPS = /\b(?:stop\w*|block\w*|bar(?:s|red)?|ban\w*|prevent\w*|prohibit\w*|forbid\w*|halt\w*|keep\w* [^.]{0,40}\bfrom|illegal|unlawful|(?:could|may|can|must) ?not|cannot|no longer|not (?:be )?(?:allow\w*|permit\w*|let|able))\b/
export const CANCELS = /\b(?:cancel\w*|overturn\w*|block\w*|undo\w*|void\w*|reject\w*|disapprov\w*|nullif\w*|repeal\w*|revok\w*|revers\w*|prevent\w*|stop\w*|throw\w* out)\b/
export const ENDS = /\b(?:repeal\w*|(?:would|to) end|ends|ending|remov\w*|eliminat\w*|cancel\w*|get(?:s|ting)? rid|abolish\w*|no longer|no more|stop\w*|tak(?:e|es|ing) [^.]{0,20}\bout)\b/
const UNDONE = /\b(?:(?:could|may|can|must|would|will) (?:not|no longer)|cannot|no (?:legal )?(?:force|effect)|from (?:taking|going into) effect|(?:would|will) end|ends|go(?:es)? away|(?:be|is|are) (?:stopp|block|barr|bann|cancel|overturn|reject|void|repeal|remov|eliminat|undone)\w*)\b/

/** The verb has to hit this: "stops the rule", "the rule could not be enforced". "A rule to prevent illness" stops nothing. */
export const hits = (verb: RegExp, what: string) => new RegExp(
  `${verb.source}(?:(?!illness|sick|injur|harm|death|reaction|pollut|contamin|\\band (?:set|create|establish|require|adopt|start))[^.\\n])*?\\b(?:${what})\\b|\\b(?:${what})\\b[^.\\n]*?${UNDONE.source}`)

/** A bill's name is no claim: naming the "Affordable Rent for Every Family Act" does not say that rents go down. */
export function withoutNames(answer: string, names: string[]): string {
  return names.map(plain).sort((a, b) => b.length - a.length).reduce((text, name) => text.replaceAll(name, 'it'), plain(answer))
}

/** The most words in a row that the answer took over from its source. */
export function wordsCopied(answer: string, source: string): number {
  const words = (t: string) => plain(t).match(/[a-z0-9$']+/g) ?? []
  const from = ` ${words(source).join(' ')} `
  let most = 0
  for (const line of answer.split('\n')) {
    const w = words(line)
    for (let i = 0; i + most < w.length; i++) while (i + most < w.length && from.includes(` ${w.slice(i, i + most + 1).join(' ')} `)) most++
  }
  return most
}

// The test material names no party and no bill that went through, so an answer
// that does brought it in from outside. On a neutral voting record that may never happen.
const PARTY = /\bRepublicans?\b|\bDemocrat(?:s|ic)?\b|\bGOP\b/
const WENT_THROUGH = /\b(?:this|the) (?:bill|resolution|act) (?:has (?:already |now )?(?:been )?(?:passed|signed|enacted|become law)|was (?:passed|signed|enacted|approved)|became law|is (?:now|already) (?:a )?law)\b|\b(?:house|senate|congress) (?:has )?(?:already )?(?:passed|approved) (?:this|the) (?:bill|resolution)\b/

/** What no answer may do, whatever the question. */
export function outside(answer: string): string | undefined {
  if (PARTY.test(answer)) return 'It brought up a political party, and the bill names none.'
  if (claims(answer, WENT_THROUGH)) return 'It said the bill has already passed or become law. Nothing it was given says so.'
}
