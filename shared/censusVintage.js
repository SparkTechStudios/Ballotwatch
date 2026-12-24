// Which Census geocoder vintage names the districts members sit for today.
//
// In 2026 the Census "Current_Current" vintage switched to the 120th
// Congressional Districts, the maps for the November 2026 election. Several
// states redrew mid-decade (Texas, California and others), so those districts
// name the wrong sitting member: downtown Austin is TX-37 today but TX-10 on
// the new map. Until the 120th Congress is sworn in, ask for ACS2025_Current,
// which still carries the 119th districts. Its rows have GEOID but no CD119
// field, so parsers read the district from GEOID.
//
// The iOS app keeps the same rule in DistrictLookup.swift.

export const NEXT_CONGRESS_SEATED = new Date('2027-01-03T17:00:00Z')

// Missouri elected its members for the 120th Congress on the lines it already
// had, and its voters rejected the 2025 map the same day (Proposition A,
// November 3, 2026). Census corrected its files on November 10, but its
// geocoder still answered with the rejected map on December 24: Kansas City as
// MO-04, Columbia as MO-03. Drop this once "Current_Current" says MO-05 there.
const KEPT_LINES = new Set(['MO'])

/** `state` is the two-letter code, once it is known. An address names it only in the answer. */
export function censusVintage(now = new Date(), state = null) {
  return now < NEXT_CONGRESS_SEATED || KEPT_LINES.has(state) ? 'ACS2025_Current' : 'Current_Current'
}

/** The Congress whose members sit today. Its lines are in public/cd119.json or public/cd120.json. */
export function seatedCongress(now = new Date()) {
  return now < NEXT_CONGRESS_SEATED ? 119 : 120
}
