// What we say a bill does, in one place: the official summary by the
// Congressional Research Service, otherwise the sentence AI wrote from the
// bill's official text, otherwise nothing.
//
// Never read the database column `bills.summary`. Until December 2026 a nightly
// step filled it with summaries guessed from the title; etl/deleteTitleSummaries.ts
// empties it. The column itself stays: iPhone apps people have installed ask for it.

import { explanationMatchesBill } from './indexGate.js'

/**
 * The sentence a stored explanation opens with. Null when it was written for
 * another title than the bill has now, or names no source: then it is a guess.
 */
export function explanationSentence(bill, row) {
  if (!row?.explanation || !row.source_kind) return null
  return explanationMatchesBill({ explanationTitle: row.bill_title, oneLiner: row.explanation }, bill) ? row.explanation : null
}

/**
 * `summary` and who wrote it. `summary_source` is "crs" for the official
 * summary. AI text always starts with "ai-", then what the AI read, in the
 * words of source_kind (shared/billExplainer.js): "ai-bill-text".
 */
export function billSummary(bill, row) {
  if (bill?.crs_summary) return { summary: bill.crs_summary, summary_source: 'crs' }
  const sentence = explanationSentence(bill, row)
  return { summary: sentence, summary_source: sentence ? `ai-${row.source_kind}` : null }
}
