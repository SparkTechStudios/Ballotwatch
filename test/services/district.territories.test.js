import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import axios from 'axios'
import { getDistrictFromAddress } from '../../src/services/district'
import { findMembersForAddress } from '../../src/services/myMembers'

// The ZIP service answers 404 for Puerto Rico, Guam, the Virgin Islands and
// American Samoa, and "MP " for Saipan. Each of them, like the District of
// Columbia, sends one delegate, whom the ZIP alone names.

const person = (bioguideId, state, chamber = 'House of Representatives', district = 0) =>
  ({ bioguideId, name: `${bioguideId}, A`, state, district, partyName: 'Democratic', terms: { item: [{ chamber, startYear: 2025 }] } })
const members = [
  person('H001103', 'Puerto Rico'), person('M001219', 'Guam'), person('P000610', 'Virgin Islands'),
  person('R000600', 'American Samoa'), person('K000404', 'Northern Mariana Islands'), person('N000147', 'District of Columbia'),
  person('X000001', 'Texas', 'House of Representatives', 37),
]
vi.mock('../../src/services/memberList', () => ({
  openMemberList: async () => ({ congress: 119, services: new Map(), first: { members }, page: async () => ({ members: [] }) }),
  putRight: async ({ members: listed }) => listed,
  listNote: () => '',
  isOver: () => false,
}))

describe('a ZIP in a place with a delegate', () => {
  let get
  beforeEach(() => { get = vi.spyOn(axios, 'get').mockRejectedValue(Object.assign(new Error('404'), { response: { status: 404 } })) })
  afterEach(() => get.mockRestore())

  it.each([
    ['00601', 'PR', 'H001103'], ['00901', 'PR', 'H001103'], ['00802', 'VI', 'P000610'], ['96799', 'AS', 'R000600'],
    ['96910', 'GU', 'M001219'], ['96932', 'GU', 'M001219'], ['96950', 'MP', 'K000404'],
  ])('%s names the delegate of %s without asking the ZIP service', async (zip, state, id) => {
    expect(await getDistrictFromAddress(zip)).toEqual({ state, district: '0', fullAddress: zip })
    const found = await findMembersForAddress({ zip })
    expect([found.state, found.district, found.members.map((m) => m.bioguideId)]).toEqual([state, '0', [id]])
    expect(get).not.toHaveBeenCalled()
  })

  it('takes no house number for a ZIP code', async () => {
    for (const address of ['96910 Main St, Portland, OR 97201', '00901 Main St, Portland, Oregon']) {
      expect(await getDistrictFromAddress(address)).toEqual({ state: 'OR', district: null, needsDistrict: true })
    }
    expect(await getDistrictFromAddress(' 00901-1234 ')).toMatchObject({ state: 'PR', district: '0' })
  })

  it('names the delegate of the District of Columbia', async () => {
    get.mockResolvedValue({ data: { places: [{ 'state abbreviation': 'DC', 'place name': 'Washington' }] } })
    expect(await getDistrictFromAddress('20001')).toMatchObject({ state: 'DC', district: '0', city: 'Washington' })
    const found = await findMembersForAddress({ zip: '20001' })
    expect(found.members.map((m) => m.bioguideId)).toEqual(['N000147'])
  })

  it('still asks for the street in a state with several districts', async () => {
    get.mockResolvedValue({ data: { places: [{ 'state abbreviation': 'TX', 'place name': 'Austin' }] } })
    expect(await getDistrictFromAddress('78701')).toMatchObject({ state: 'TX', district: null, needsDistrict: true })
  })
})
