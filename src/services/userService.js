// User service for managing user data (location, favorites)
// Uses localStorage for now, can be upgraded to Supabase
//
// Several people can use one browser, so everything here belongs to an account:
// `owner` is its id. Without one it belongs to the visitors of this browser, and
// no account ever sees it.

import { keptKey } from '../config/cta'
import { storedUser } from '../utils/storedSession'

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

// The browser tells only the other tabs that something was stored ("storage").
// This is for what is open in the same one.
export const USER_DATA_SAVED = 'bw-user-data-saved'

// Save user data
const saveUserData = (data, owner) => {
  try { localStorage.setItem(keyOf(owner), JSON.stringify(data)) } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(USER_DATA_SAVED))
}

// Until this moment the browser kept one `userData` for everybody who used it,
// and showed it to every account. An account that was signed in here by then
// keeps it. A page of the old version can still be open and write there again:
// then, or when somebody else has signed in since, nobody can say whose it is.
// It is put aside and never shown.
const ACCOUNTS_APART = Date.parse('2026-12-27T08:00:00Z')
export const giveOldDataAnOwner = () => {
  try {
    const old = localStorage.getItem('userData')
    if (!old) return
    const reader = storedUser()
    const theirs = Date.parse(reader?.last_sign_in_at) < ACCOUNTS_APART && !localStorage.getItem(keyOf(reader.id))
    localStorage.setItem(keyOf(theirs ? reader.id : 'unclaimed'), old)
    localStorage.removeItem('userData')
  } catch { /* storage blocked or full: it waits where it is, and nothing reads it there */ }
}

export const isSame = (one, other) => JSON.stringify(one) === JSON.stringify(other)

// Save user address. The newest one wins, so nothing older may still be waiting.
export const saveUserAddress = (address, owner) => {
  dropHeldAddress()
  const data = getUserData(owner)
  if (!isSame(data.address, address)) delete data.seat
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
  delete data.seat
  saveUserData(data, owner)
}

/**
 * The seat that the saved address lies in: its state and district, from a
 * lookup. With it nobody has to ask the Census again to say who holds it
 * (AccountSheet.jsx, MyPolitician.jsx). Never their names: those are in the
 * list of members, and can be others tomorrow. The seat belongs to that address
 * and to one Congress.
 *
 * `address` is the one that was looked up: when another tab has saved a
 * different one meanwhile, or somebody has pressed "Clear", nothing is kept.
 * `asked` is when that lookup began. Two tabs can look the same address up, and
 * the answer to the newer question stays, whichever comes last. That goes for
 * "nobody could tell the district" (null) too: it takes the older answer away,
 * and keeps an even older one from coming back.
 *
 * Returns the seat to go by: this one, or a newer one that is kept already.
 */
export const saveSeat = ({ congress, state, district, asked }, address, owner) => {
  const seat = { congress, state, district, asked }
  const data = getUserData(owner)
  if (!data.address || !isSame(data.address, address)) return seat
  if (data.seat?.congress === congress && data.seat.asked > asked) return data.seat
  data.seat = seat
  saveUserData(data, owner)
  return seat
}

/** What the last lookup of the saved address in this Congress said, also when that is no district. Null without one. */
export const getLastLookup = (congress, owner) => {
  const { address, seat } = getUserData(owner)
  return address && seat?.congress === congress ? seat : null
}

/** The seat of the saved address in this Congress, or null. */
export const getSeat = (congress, owner) => {
  const seat = getLastLookup(congress, owner)
  return seat && seat.district !== null ? seat : null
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
