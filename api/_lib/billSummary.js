// What we say a bill does, in one place: the official summary by the
// Congressional Research Service, otherwise the sentence AI wrote from the
// bill's official text, otherwise nothing.
//
// Never read the database column `bills.summary`. Until December 2026 a nightly
// step filled it with summaries guessed from the title (etl/deleteTitleGuesses.ts).
// The column itself stays: iPhone apps people have installed ask for it.

import { explanationMatchesBill } from './indexGate.js'

// What AI read, in the words of source_kind (shared/billExplainer.js): the bill's
// own text, whole, or the outline and opening of a long one. Or the official
// summary, for a bill whose text is not out yet.
const FROM_TEXT = new Set(['bill-text', 'bill-text-partial'])
const SOURCES = new Set([...FROM_TEXT, 'crs-summary'])

/**
 * The sentence a stored explanation opens with. Null when it was written for
 * another title than the bill has now, or from anything else: then it is a guess.
 */
export function explanationSentence(bill, row) {
  if (!row?.explanation || !SOURCES.has(row.source_kind)) return null
  return explanationMatchesBill({ explanationTitle: row.bill_title, oneLiner: row.explanation }, bill) ? row.explanation : null
}

/**
 * `summary` and who wrote it. `summary_source` is "crs" for the official
 * summary. AI text always starts with "ai-", then what the AI read:
 * "ai-bill-text". What AI wrote from the official summary is an explanation
 * on the bill's page, with that said next to it, and no summary of the bill.
 */
export function billSummary(bill, row) {
  if (bill?.crs_summary) return { summary: bill.crs_summary, summary_source: 'crs' }
  const sentence = FROM_TEXT.has(row?.source_kind) ? explanationSentence(bill, row) : null
  return { summary: sentence, summary_source: sentence ? `ai-${row.source_kind}` : null }
}

/**
 * `summary` for a place without a byline, a link preview or a search result:
 * AI text names its author there too. `cut` shortens a text to a length.
 */
export function signedSummary({ summary, summary_source: source }, max, cut) {
  if (!source?.startsWith('ai-')) return cut(summary, max)
  const author = ' (Written by AI from the bill’s text.)'
  return cut(summary, max - author.length) + author
}
