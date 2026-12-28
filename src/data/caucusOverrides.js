// For the Voting Pattern Analysis: independents caucusing with a party are
// treated as members of that party when computing party-majority direction
// and crossover rate. The list is in shared/caucus.js.
import { CAUCUS_OVERRIDES } from '../../shared/caucus.js'

export { CAUCUS_OVERRIDES }

/**
 * Return the party a politician effectively votes with.
 * For independents with a caucus override, returns the caucus party.
 * For everyone else, returns the raw party (D, R, or I).
 */
export function effectiveParty(bioguideId, rawParty) {
  if (CAUCUS_OVERRIDES[bioguideId]) return CAUCUS_OVERRIDES[bioguideId];
  return rawParty;
}
