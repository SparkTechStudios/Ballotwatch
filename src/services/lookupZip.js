// Keep ZIPs out of URLs, so out of server logs and analytics.
const KEY = 'bw-pending-zip'
const LIFETIME = 30 * 60 * 1000

export function rememberZip(zip) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ zip, expires: Date.now() + LIFETIME }))
  } catch {
    // The signed-in address form also works with storage disabled.
  }
}

export function pendingZip() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY))
    if (saved?.expires > Date.now() && /^[0-9]{5}$/.test(saved.zip)) return saved.zip
  } catch {
    // Ignore stale or malformed storage.
  }
  return ''
}

export function forgetZip() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Storage may be unavailable.
  }
}
