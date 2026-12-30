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

// The Congress whose members sit at `now`. Terms change at noon Eastern on
// January 3 of odd years, 17 hours after the calendar above rolls over.
const NOON_EASTERN_MS = 17 * 60 * 60 * 1000
export function getSeatedCongress(now = new Date()) {
  return getCurrentCongressForDate(new Date(now.getTime() - NOON_EASTERN_MS))
}

// The moment a Congress ends, in milliseconds.
export const congressEnds = (congress) => Date.UTC(1789 + congress * 2, 0, 3) + NOON_EASTERN_MS

// A Cache-Control header for an answer that says who serves: its times are cut
// so that no copy made in one Congress is still handed out in the next.
// `readAt` is when the reading began: an answer begun a second before noon and
// finished after it is not kept at all.
export function withinCongress(cacheControl, now = new Date(), readAt = now) {
  let left = Math.max(0, Math.floor((congressEnds(getSeatedCongress(readAt)) - now.getTime()) / 1000))
  return cacheControl.replace(/\d+/g, (seconds) => {
    const kept = Math.min(Number(seconds), left)
    left -= kept
    return String(kept)
  })
}

// Each Congress has two sessions, one a year. On January 1 and 2 of an odd
// year the old Congress is still in its second one.
export function getCurrentSession(now = new Date()) {
  const startYear = 1789 + (getCurrentCongressForDate(now) - 1) * 2
  return now.getUTCFullYear() > startYear ? 2 : 1
}
