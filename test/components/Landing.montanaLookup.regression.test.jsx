import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'
import axios from 'axios'

// REGRESSION: a Montana ZIP in the Landing lookup said "1 Representative and 2
// Senators found" and labelled it MT-AL. Montana has had two House districts
// since 2023, so a ZIP alone cannot pick the representative. This drives the
// real getDistrictFromAddress (only the ZIP service is stubbed).

import GuestRepresentativeLookup from '../../src/components/GuestRepresentativeLookup'
import { rememberZip } from '../../src/services/lookupZip'

const members = vi.hoisted(() => vi.fn().mockResolvedValue([]))
vi.mock('../../src/services/myMembers', () => ({ findMembersForDistrict: members }))

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

const zippo = { '59801': ['MT', 'Missoula'], '82001': ['WY', 'Cheyenne'] }
let get

beforeEach(() => {
  get = vi.spyOn(axios, 'get').mockImplementation(async (url) => {
    const z = String(url).match(/zippopotam\.us\/us\/(\d{5})/)?.[1]
    if (z === '00000') throw Object.assign(new Error('Not Found'), { response: { status: 404 } })
    if (z === '05401') throw Object.assign(new Error('Unavailable'), { response: { status: 503 } })
    if (z === '10001') return { data: {} }
    if (z === '09001') return { data: { places: [{ 'state abbreviation': '', 'place name': 'APO AE' }] } }
    if (!z || !zippo[z]) throw new Error(`unexpected GET ${url}`)
    const [state, place] = zippo[z]
    return { data: { places: [{ 'state abbreviation': state, 'place name': place }] } }
  })
  members.mockClear()
  track.mockReset()
})

afterEach(() => { cleanup(); get.mockRestore() })

function open(zip) {
  rememberZip(zip)
  render(
    <HelmetProvider><MemoryRouter initialEntries={['/find-my-representative?resume=zip']}>
      <GuestRepresentativeLookup />
    </MemoryRouter></HelmetProvider>
  )
}
async function lookUp(zip) {
  open(zip)
  await waitFor(() => expect(members).toHaveBeenCalled())
}

describe('ZIP lookup', () => {
  it('asks for a street address in Montana', async () => {
    await lookUp('59801')
    expect(members).toHaveBeenCalledWith('MT', null)
    expect(await screen.findByText(/Your street address finds the exact one/)).toBeTruthy()
  })

  it('resolves the Wyoming at-large district', async () => {
    await lookUp('82001')
    expect(members).toHaveBeenCalledWith('WY', '0')
    expect(await screen.findByText(/WY · At-large district/)).toBeTruthy()
  })

  it.each([
    ['a ZIP code that does not exist', '00000', /Check your ZIP code/, 'lookup_no_match'],
    ['a military ZIP code, which has no state', '09001', /Check your ZIP code/, 'lookup_no_match'],
    ['a ZIP code service that is down', '05401', /could not load your representatives/, 'lookup_error'],
    ['a ZIP code service that answers nothing', '10001', /could not load your representatives/, 'lookup_error'],
  ])('tells %s apart', async (_, zip, message, event) => {
    open(zip)
    expect(await screen.findByText(message)).toBeTruthy()
    expect(track.mock.calls).toEqual([[event, { by: 'zip' }]])
    expect(members).not.toHaveBeenCalled()
  })
})
