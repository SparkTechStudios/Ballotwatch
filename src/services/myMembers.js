// Resolve a person's own members of Congress (House member + 2 senators) from
// a saved or typed location, reusing the lookups the rest of the app uses.
// Read-only: every call here is a GET to a public lookup service.

import {
  getDistrictFromAddress,
  getCongressionalDistrict,
  getHouseRepForDistrict,
  getSenatorsForState,
} from './district'
import { getMemberDetails } from './congress'
import { hasOneSeat } from '../../shared/atLargeStates.js'

/**
 * @param {{ street?: string, city?: string, state?: string, zip?: string }} address
 * @returns {Promise<null | { state: string, district: string|null, members: object[] }>}
 */
export async function findMembersForAddress(address) {
  if (!address) return null
  const street = String(address.street || '').trim()
  const city = String(address.city || '').trim()
  const zip = String(address.zip || '').trim()
  let state = address.state ? String(address.state).trim().toUpperCase() : null
  let district = null

  // The Census finds a street also with the ZIP code of an earlier address next to it.
  const lookUpStreet = async () => {
    const cd = await getCongressionalDistrict(street, city, state, zip)
    if (cd?.district == null) return
    district = String(cd.district)
    if (cd.state) state = cd.state
  }
  if (street && state) await lookUpStreet()

  if (district == null && /^\d{5}$/.test(zip)) {
    // Without a state there is nothing to go on when the ZIP service is down.
    const info = await getDistrictFromAddress(zip).catch((error) => { if (!state) throw error; return null })
    if (info?.state && info.state !== state) {
      // The address says one state and its ZIP code another. One of them is old
      // or wrong, and a letter to the wrong person is worse than asking again.
      if (street && state) return null
      state = info.state
      if (street) await lookUpStreet()
    }
  }

  // One seat for the whole place needs no street, and the Census can miss one.
  // Montana and the other states with several districts need it.
  if (district == null && hasOneSeat(state)) district = '0'

  if (!state) return null
  const members = await findMembersForDistrict(state, district)
  return { state, district, members }
}

/**
 * The members for a state and (optionally) a House district. With no
 * district only the senators come back: a ZIP alone does not say which House
 * district someone lives in, so we never guess one.
 * @returns {Promise<object[]>} House member first, then senators, each with `chamber`.
 */
export async function findMembersForDistrict(state, district = null) {
  const [house, senators] = await Promise.allSettled([
    district != null ? getHouseRepForDistrict(state, district) : Promise.resolve(null),
    getSenatorsForState(state),
  ])

  const members = []
  if (house.status === 'fulfilled' && house.value) members.push({ ...house.value, chamber: 'house' })
  if (senators.status === 'fulfilled') {
    for (const s of senators.value || []) members.push({ ...s, chamber: 'senate' })
  }
  if (!members.length && senators.status === 'rejected') throw senators.reason
  if (!members.length && house.status === 'rejected') {
    throw house.reason
  }
  return members
}

/** Official website, office phone, and display name for one member, from Congress.gov. */
export async function getMemberContact(bioguideId) {
  const m = await getMemberDetails(bioguideId)
  if (!m) return {}
  return {
    officialWebsiteUrl: m.officialWebsiteUrl || null,
    phone: m.addressInformation?.phoneNumber || null,
    name: m.directOrderName || null,
  }
}
