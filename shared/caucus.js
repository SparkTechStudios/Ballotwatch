/**
 * Independents who caucus with a party. Their votes are compared with that
 * party's, in the nightly totals and on the site.
 *
 * MUST MATCH `INDEPENDENT_CAUCUS` in etl/recomputeRollCallStats.ts.
 *
 * Keys are Congress.gov bioguide IDs. Values are 'D' or 'R'.
 */
export const CAUCUS_OVERRIDES = {
  S000033: 'D', // Bernie Sanders (I-VT) caucuses with Democrats
  K000383: 'D', // Angus King (I-ME) caucuses with Democrats
};

/**
 * Whom the "votes with party" figure compares a member with: 'Democrats' or
 * 'Republicans'. Null for an independent without a caucus on record: they
 * would be compared with themselves, and agree with everything.
 */
export function votesComparedWith(bioguideId, party) {
  const letter = CAUCUS_OVERRIDES[bioguideId] || String(party || '').trim().charAt(0).toUpperCase()
  return { D: 'Democrats', R: 'Republicans' }[letter] || null
}
