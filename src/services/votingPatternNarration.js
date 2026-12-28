/**
 * Voting Pattern Narration
 *
 * Takes pre-ranked notable votes and returns one-sentence, record-based
 * narrations. The wording is deterministic because every relevant fact is
 * already present in the recorded vote data; analysis must not depend on an
 * external model account or introduce model-authored interpretation.
 */

/**
 * Build a deterministic sentence from recorded vote fields.
 */
function templateNarration(vote, matched, partyDirection, others) {
  const said = vote.position === 'Yea' || vote.position === 'Yes' ? 'yes' : 'no'
  if (matched === null || !others) return `Voted ${said}.`
  return matched ? `Voted ${said}, like most ${others}.` : `Voted ${said}. Most ${others} voted ${partyDirection === 1 ? 'yes' : 'no'}.`
}

/**
 * Narrate a list of ranked votes. Returns parallel array of strings.
 *
 * @param {Array} annotated - per-vote metadata [{vote, matched, pDir, others}], `others` as in shared/caucus.js
 * @returns {Promise<{narrations: string[], degraded: boolean}>}
 */
export async function narrateVotes(annotated) {
  if (!annotated?.length) return { narrations: [], degraded: false }
  return {
    narrations: annotated.map(a => templateNarration(a.vote, a.matched, a.pDir, a.others)),
    degraded: false,
  }
}

// Exposed for unit testing.
export const __internal = { templateNarration }
