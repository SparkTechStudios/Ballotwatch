// A date in the congressional record ("2026-12-20") is a calendar day with no
// time zone. `new Date('2026-12-20')` is midnight UTC, which is the evening of
// the 19th in Washington, so a page that formats it in the reader's own time
// zone shows every vote and bill action a day early in the United States.
// Real moments (with a time) still show in the reader's time zone.
const DAY = /^\d{4}-\d{2}-\d{2}$/

export function recordDate(value, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-US', DAY.test(value) ? { ...options, timeZone: 'UTC' } : options)
}
