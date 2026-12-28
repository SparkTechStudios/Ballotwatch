/**
 * How U.S. House districts voted for president in 2024, in points between the two. For the comparison with how a
 * district leans in Voting Pattern Analysis, which only asks who won.
 *
 * The lines are those of the election of November 2024, on which the members of the 119th Congress were elected. Several states
 * have new ones for the 120th: read these again when its members are compared.
 *
 * Read on December 27, 2026 from the table of recent statewide results of each district on Wikipedia, and compared with
 * The Downballot's returns by district (the-downballot.com). They name the same winner in all eight.
 *
 * These are eight of 435. For any other district there is no comparison, and the page says so.
 *
 * Keys: "{state}-{number}". A state with one district is in stateLean2024.js.
 */

export const DISTRICT_LEAN_2024 = {
  'CA-11': { harrisMargin: 68, trumpMargin: 0 }, // Harris 82, Trump 14
  'NY-14': { harrisMargin: 32, trumpMargin: 0 }, // 65, 33
  'LA-4': { harrisMargin: 0, trumpMargin: 53 },  // 23, 76
  'TX-21': { harrisMargin: 0, trumpMargin: 23 }, // 38, 61
  'FL-27': { harrisMargin: 0, trumpMargin: 15 }, // 42, 57
  'PA-7': { harrisMargin: 0, trumpMargin: 3 },   // 48, 51: 196,712 votes and 209,881
  'CA-22': { harrisMargin: 0, trumpMargin: 6 },  // 46, 52
  'MI-7': { harrisMargin: 0, trumpMargin: 1 },   // 49, 50: 224,740 votes and 230,678
};

/**
 * Look up district lean.
 * @param {string} state - Two-letter state abbreviation.
 * @param {string|number} district - District number.
 * @returns {{harrisMargin: number, trumpMargin: number} | null}
 */
export function getDistrictLean(state, district) {
  if (!state) return null;
  return DISTRICT_LEAN_2024[`${state.toUpperCase()}-${district}`] ?? null;
}
