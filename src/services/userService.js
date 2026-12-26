// User service for managing user data (location, favorites)
// Uses localStorage for now, can be upgraded to Supabase

import { keptKey } from '../config/cta'

const USER_DATA_KEY = 'userData'

// Get all user data
export const getUserData = () => {
  try {
    const data = localStorage.getItem(USER_DATA_KEY)
    return data ? JSON.parse(data) : {}
  } catch {
    return {}
  }
}

// Save user data
const saveUserData = (data) => {
  try { localStorage.setItem(USER_DATA_KEY, JSON.stringify(data)) } catch { /* storage unavailable */ }
}

const PENDING_ADDRESS_KEY = 'bw-pending-address'

// A lookup takes a while. When this is another text at its end than at its start,
// the reader has saved, cleared or left another address since, and the lookup saves
// nothing. `changes` counts them, here and in every other tab, also one that still
// runs an older version of the site: the browser tells the others of each change.
let changes = 0
const addressIn = (userData) => { try { return JSON.stringify(JSON.parse(userData).address) } catch { return undefined } }
if (typeof window !== 'undefined') window.addEventListener('storage', ({ key, oldValue, newValue }) => {
  if (key === PENDING_ADDRESS_KEY || key === null || (key === USER_DATA_KEY && addressIn(oldValue) !== addressIn(newValue))) changes += 1
})
export const addressMark = () => {
  let pending = null
  try { pending = localStorage.getItem(PENDING_ADDRESS_KEY) } catch { /* storage unavailable */ }
  return JSON.stringify([changes, getUserAddress(), pending])
}

// Save user address. The newest one wins, so nothing older may still be waiting.
export const saveUserAddress = (address) => {
  dropHeldAddress()
  const data = getUserData()
  data.address = address
  saveUserData(data)
  return address
}

// A visitor asked to save an address before having an account. It waits here,
// apart from the saved one, so nothing on a public page can show it to the next
// person at this computer. localStorage, because the confirmation email opens a
// new tab. Only that visitor's own sign-up carries the key, in ?next=
// (config/cta.js).
const PENDING_LIFETIME = 30 * 60 * 1000
export const holdAddress = (address, key) => {
  try { localStorage.setItem(PENDING_ADDRESS_KEY, JSON.stringify({ key, address, expires: Date.now() + PENDING_LIFETIME })) } catch { /* storage unavailable */ }
  changes += 1
}
// Every other change of the address begins with this.
function dropHeldAddress() {
  try { localStorage.removeItem(PENDING_ADDRESS_KEY) } catch { /* storage unavailable */ }
  changes += 1
}
// Call only where a sign-in was just completed here (Auth, AuthCallback), never
// because a session exists: another tab's sign-in reaches this one too. Saves the
// address if this sign-in carries its key, and throws it away if it does not.
export const claimHeldAddress = (nextPath) => {
  try {
    const held = JSON.parse(localStorage.getItem(PENDING_ADDRESS_KEY))
    dropHeldAddress()
    if (held?.key && held.key === keptKey(nextPath) && held.address && held.expires > Date.now()) saveUserAddress(held.address)
  } catch { /* nothing usable was waiting */ }
}

// Get user address
export const getUserAddress = () => {
  const data = getUserData()
  return data.address || null
}

// Clear user address
export const clearUserAddress = () => {
  dropHeldAddress()
  const data = getUserData()
  delete data.address
  saveUserData(data)
}

// Add politician to favorites
export const addFavorite = (politician) => {
  const data = getUserData()
  if (!data.favorites) {
    data.favorites = []
  }

  // Check if already favorited
  if (!data.favorites.find(f => f.bioguideId === politician.bioguideId)) {
    data.favorites.push({
      bioguideId: politician.bioguideId,
      name: politician.name,
      party: politician.party || politician.partyName,
      state: politician.state,
      chamber: politician.chamber,
      addedAt: new Date().toISOString()
    })
    saveUserData(data)
    console.log('[UserService] Added favorite:', politician.name)
  }
  return data.favorites
}

// Remove politician from favorites
export const removeFavorite = (bioguideId) => {
  const data = getUserData()
  if (data.favorites) {
    data.favorites = data.favorites.filter(f => f.bioguideId !== bioguideId)
    saveUserData(data)
    console.log('[UserService] Removed favorite:', bioguideId)
  }
  return data.favorites || []
}

// Get all favorites
export const getFavorites = () => {
  const data = getUserData()
  return data.favorites || []
}

// Check if politician is favorited
export const isFavorite = (bioguideId) => {
  const favorites = getFavorites()
  return favorites.some(f => f.bioguideId === bioguideId)
}

// Toggle favorite status
export const toggleFavorite = (politician) => {
  if (isFavorite(politician.bioguideId)) {
    removeFavorite(politician.bioguideId)
    return false
  } else {
    addFavorite(politician)
    return true
  }
}
