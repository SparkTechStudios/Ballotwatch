// BallotWatch's display and ingest calendar rolls over on January 3 UTC in
// odd years. Using UTC keeps browser and ETL defaults in agreement.
export function getCurrentCongressForDate(date) {
  const year = date.getUTCFullYear()
  const effectiveYear = date < Date.UTC(year, 0, 3) ? year - 1 : year
  return Math.floor((effectiveYear - 1789) / 2) + 1
}

export function getCurrentCongress(now = new Date()) {
  return getCurrentCongressForDate(now)
}

// Each Congress has two sessions, one a year. On January 1 and 2 of an odd
// year the old Congress is still in its second one.
export function getCurrentSession(now = new Date()) {
  const startYear = 1789 + (getCurrentCongressForDate(now) - 1) * 2
  return now.getUTCFullYear() > startYear ? 2 : 1
}
