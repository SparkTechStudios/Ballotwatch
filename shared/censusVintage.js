// Which House district lines go with which list of members.
//
// In 2026 the Census "Current_Current" vintage switched to the 120th
// Congressional Districts, the maps for the November 2026 election. Several
// states redrew mid-decade (Texas, California and others), so those districts
// name the wrong member while the 119th Congress sits: downtown Austin is
// TX-37 today but TX-10 on the new map. ACS2025_Current still carries the
// 119th districts. Its rows have GEOID but no CD119 field, so parsers read the
// district from GEOID.
//
// The lines follow the member list, not the clock. Congress.gov can take a day
// or more after January 3 to list the new members, and old members on new
// lines name the wrong person just as new members on old lines do.
//
// The iOS app keeps the same rule in DistrictLookup.swift.

const NEXT_CONGRESS_SEATED = new Date('2027-01-03T17:00:00Z')

/** The Congress that sits at `now`. */
export function seatedCongress(now = new Date()) {
  return now < NEXT_CONGRESS_SEATED ? 119 : 120
}

/**
 * The Congress that a Congress.gov list of all members belongs to. `since`
 * holds the year each member's latest term began: every new Congress brings
 * dozens of members who began that year. Without a list, the calendar decides.
 */
export function listedCongress(since, now = new Date()) {
  if (!since.length) return seatedCongress(now)
  return since.some((year) => year >= 2027) ? 120 : 119
}

// Missouri elected its members for the 120th Congress on the lines it already
// had, and its voters rejected the 2025 map the same day (Proposition A,
// November 3, 2026). Census corrected its files on November 10, but its
// geocoder still answered with the rejected map on December 24: Kansas City as
// MO-04, Columbia as MO-03. Drop this once "Current_Current" says MO-05 there.
const KEPT_LINES = new Set(['MO'])

/** The Census vintage with the lines of `congress`. An address names its `state` only in the answer. */
export function censusVintage(congress, state = null) {
  return congress < 120 || KEPT_LINES.has(state) ? 'ACS2025_Current' : 'Current_Current'
}
