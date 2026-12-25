// Keep ZIPs out of URLs, so out of server logs and analytics.
const KEY = 'bw-pending-zip'
const LIFETIME = 30 * 60 * 1000
let held = null // the same, for a browser that blocks storage

export function rememberZip(zip) {
  held = { zip, expires: Date.now() + LIFETIME }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(held))
    held = null
  } catch {
    // Storage is off or full: the copy above lasts until the page is reloaded.
  }
}

export function pendingZip() {
  try {
    if (!held) {
      const saved = JSON.parse(sessionStorage.getItem(KEY))
      if (saved?.expires > Date.now() && /^[0-9]{5}$/.test(saved.zip)) return saved.zip
    }
  } catch {
    // Ignore stale or malformed storage.
  }
  return held?.expires > Date.now() ? held.zip : ''
}

export function forgetZip() {
  held = null
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Storage may be unavailable.
  }
}
