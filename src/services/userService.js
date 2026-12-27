// User service for managing user data (location, favorites)
// Uses localStorage for now, can be upgraded to Supabase
//
// Several people can use one browser, so everything here belongs to an account:
// `owner` is its id. Without one it belongs to the visitors of this browser, and
// no account ever sees it.

import { keptKey } from '../config/cta'
import { storedUserId } from '../utils/storedSession'

const keyOf = (owner) => `userData:${owner || 'visitor'}`

// Get all user data
export const getUserData = (owner) => {
  try {
    const data = localStorage.getItem(keyOf(owner))
    return data ? JSON.parse(data) : {}
  } catch {
    return {}
  }
}

// Save user data
const saveUserData = (data, owner) => {
  try { localStorage.setItem(keyOf(owner), JSON.stringify(data)) } catch { /* storage unavailable */ }
}

// Until December 27, 2026 there was one `userData` for everybody who used this
// browser. It goes to the account that is signed in here when the new version
// starts, because the old one showed it to that account on every visit. With
// nobody signed in nobody can say whose it is: it is put aside and never shown.
// Call once, before anything can sign somebody in.
export const giveOldDataAnOwner = () => {
  try {
    const old = JSON.parse(localStorage.getItem('userData'))
    if (!old) return
    const owner = storedUserId() || 'unclaimed'
    localStorage.setItem(keyOf(owner), JSON.stringify({ ...getUserData(owner), ...old }))
    localStorage.removeItem('userData')
  } catch { /* storage unavailable, or nothing readable in it */ }
}

// Save user address. The newest one wins, so nothing older may still be waiting.
export const saveUserAddress = (address, owner) => {
  dropHeldAddress()
  const data = getUserData(owner)
  data.address = address
  saveUserData(data, owner)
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
}
function dropHeldAddress() {
  try { localStorage.removeItem(PENDING_ADDRESS_KEY) } catch { /* storage unavailable */ }
}
// Call only where a sign-in was just completed here (Auth, AuthCallback), never
// because a session exists: another tab's sign-in reaches this one too. Saves the
// address if this sign-in carries its key, and throws it away if it does not.
export const claimHeldAddress = (nextPath, owner) => {
  try {
    const held = JSON.parse(localStorage.getItem(PENDING_ADDRESS_KEY))
    dropHeldAddress()
    if (held?.key && held.key === keptKey(nextPath) && held.address && held.expires > Date.now()) saveUserAddress(held.address, owner)
  } catch { /* nothing usable was waiting */ }
}

// Get user address
export const getUserAddress = (owner) => {
  const data = getUserData(owner)
  return data.address || null
}

// Clear user address
export const clearUserAddress = (owner) => {
  dropHeldAddress()
  const data = getUserData(owner)
  delete data.address
  saveUserData(data, owner)
}

// Add politician to favorites
export const addFavorite = (politician, owner) => {
  const data = getUserData(owner)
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
    saveUserData(data, owner)
    console.log('[UserService] Added favorite:', politician.name)
  }
  return data.favorites
}

// Remove politician from favorites
export const removeFavorite = (bioguideId, owner) => {
  const data = getUserData(owner)
  if (data.favorites) {
    data.favorites = data.favorites.filter(f => f.bioguideId !== bioguideId)
    saveUserData(data, owner)
    console.log('[UserService] Removed favorite:', bioguideId)
  }
  return data.favorites || []
}

// Get all favorites
export const getFavorites = (owner) => {
  const data = getUserData(owner)
  return data.favorites || []
}

// Check if politician is favorited
export const isFavorite = (bioguideId, owner) => {
  const favorites = getFavorites(owner)
  return favorites.some(f => f.bioguideId === bioguideId)
}

// Toggle favorite status
export const toggleFavorite = (politician, owner) => {
  if (isFavorite(politician.bioguideId, owner)) {
    removeFavorite(politician.bioguideId, owner)
    return false
  } else {
    addFavorite(politician, owner)
    return true
  }
}
