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

// How often an address was saved, cleared or left for a sign-up in this browser. A
// lookup takes a while. When this has gone up by the time it ends, the reader has
// decided something newer, perhaps in another tab, and the lookup saves nothing.
export const addressChanges = () => getUserData().addressChanges || 0
const changeAddress = (change = () => {}) => {
  const data = getUserData()
  change(data)
  data.addressChanges = (data.addressChanges || 0) + 1
  saveUserData(data)
}

// Save user address. The newest one wins, so nothing older may still be waiting.
export const saveUserAddress = (address) => {
  dropHeldAddress()
  changeAddress((data) => { data.address = address })
  return address
}

// A visitor asked to save an address before having an account. It waits here,
// apart from the saved one, so nothing on a public page can show it to the next
// person at this computer. localStorage, because the confirmation email opens a
// new tab. Only that visitor's own sign-up carries the key, in ?next=
// (config/cta.js).
const PENDING_ADDRESS_KEY = 'bw-pending-address'
const PENDING_LIFETIME = 30 * 60 * 1000
export const holdAddress = (address, key) => {
  try { localStorage.setItem(PENDING_ADDRESS_KEY, JSON.stringify({ key, address, expires: Date.now() + PENDING_LIFETIME })) } catch { /* storage unavailable */ }
  changeAddress()
}
function dropHeldAddress() {
  try { localStorage.removeItem(PENDING_ADDRESS_KEY) } catch { /* storage unavailable */ }
}
// Call only where a sign-in was just completed here (Auth, AuthCallback), never
// because a session exists: another tab's sign-in reaches this one too. Saves the
// address if this sign-in carries its key, and throws it away if it does not.
export const claimHeldAddress = (nextPath) => {
  try {
    const held = JSON.parse(localStorage.getItem(PENDING_ADDRESS_KEY))
    dropHeldAddress()
    if (held?.key && held.key === keptKey(nextPath) && held.address && held.expires > Date.now()) saveUserAddress(held.address)
    else if (held) changeAddress()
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
  changeAddress((data) => { delete data.address })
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
