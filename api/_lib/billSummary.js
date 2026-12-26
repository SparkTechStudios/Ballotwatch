// What we say a bill does, in one place: the official summary by the
// Congressional Research Service, otherwise the sentence AI wrote from the
// bill's official text, otherwise nothing.
//
// Never read the database column `bills.summary`. Until December 2026 a nightly
// step filled it with summaries guessed from the title (etl/deleteTitleGuesses.ts).
// The column itself stays: iPhone apps people have installed ask for it.

import { explanationMatchesBill } from './indexGate.js'

/**
 * The sentence a stored explanation opens with. Null when it was written for
 * another title than the bill has now, or names no source: then it is a guess.
 */
export function explanationSentence(bill, row) {
  if (!row?.explanation || !row.source_kind) return null
  return explanationMatchesBill({ explanationTitle: row.bill_title, oneLiner: row.explanation }, bill) ? row.explanation : null
}

// The bill's own text, whole, or the outline and opening of a long one.
const FROM_TEXT = new Set(['bill-text', 'bill-text-partial'])

/**
 * `summary` and who wrote it. `summary_source` is "crs" for the official
 * summary. AI text always starts with "ai-", then what the AI read, in the
 * words of source_kind (shared/billExplainer.js): "ai-bill-text".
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
