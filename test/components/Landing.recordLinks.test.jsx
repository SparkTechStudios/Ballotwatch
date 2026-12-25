import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

// Exercise both sides of the signup handoff without creating a real account.
const { services } = vi.hoisted(() => ({
  services: {
    getRecentFloorVotes: vi.fn(),
    getDistrictFromAddress: vi.fn(),
    findMembersForDistrict: vi.fn(),
  },
}))

vi.mock('../../src/services/floorVotes', async (importOriginal) => ({ ...(await importOriginal()), getRecentFloorVotes: services.getRecentFloorVotes }))
vi.mock('../../src/services/floorSchedule', async (importOriginal) => ({ ...(await importOriginal()), getFloorSchedule: vi.fn().mockResolvedValue(null) }))
vi.mock('../../src/services/congress', () => ({
  getRecentBills: vi.fn().mockResolvedValue([]),
  getFeaturedMembers: vi.fn().mockResolvedValue([]),
  getTrendingBills: vi.fn().mockResolvedValue([]),
}))
vi.mock('../../src/services/userService', () => ({ saveUserAddress: vi.fn() }))
vi.mock('../../src/services/district', async (importOriginal) => ({ ...(await importOriginal()), getDistrictFromAddress: services.getDistrictFromAddress }))
vi.mock('../../src/services/myMembers', () => ({ findMembersForDistrict: services.findMembersForDistrict }))

import GuestRepresentativeLookup from '../../src/components/GuestRepresentativeLookup'
import { rememberZip } from '../../src/services/lookupZip'
import Landing from '../../src/components/Landing'

const senators = [
  { bioguideId: 'S000033', name: 'Sanders, Bernard', chamber: 'senate' },
  { bioguideId: 'W000800', name: 'Welch, Peter', chamber: 'senate' },
]

function lookUp(zip) {
  rememberZip(zip)
  render(
    <HelmetProvider><MemoryRouter initialEntries={['/find-my-representative?resume=zip']}>
      <GuestRepresentativeLookup />
    </MemoryRouter></HelmetProvider>,
  )
}

function LookupHandoff() {
  const location = useLocation()
  return <output>{location.pathname}{location.search}</output>
}

beforeEach(() => {
  Object.values(services).forEach((m) => m.mockReset())
  services.getRecentFloorVotes.mockResolvedValue({ votes: [], recordedThrough: null })
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
  window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }
})
afterEach(() => { cleanup(); sessionStorage.clear() })

it('opens account creation without putting a ZIP in the URL', () => {
  render(
    <HelmetProvider><MemoryRouter><Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/auth" element={<LookupHandoff />} />
    </Routes></MemoryRouter></HelmetProvider>,
  )
  fireEvent.change(screen.getByLabelText('ZIP code'), { target: { value: '05401' } })
  fireEvent.submit(document.querySelector('.hero form'))
  // The ZIP waits in this browser for the lookup page; the address only says that one is waiting.
  const next = document.querySelector('output').textContent
  expect(next).toBe('/auth?mode=signup&next=%2Ffind-my-representative%3Fresume%3Dzip')
  expect(next).not.toContain('05401')
  expect(JSON.parse(sessionStorage.getItem('bw-pending-zip')).zip).toBe('05401')
  expect(services.findMembersForDistrict).not.toHaveBeenCalled()
})

describe('Account lookup: record links', () => {
  it('retries the same ZIP after a roster error without storing it', async () => {
    services.getDistrictFromAddress.mockResolvedValue({ state: 'VT' })
    services.findMembersForDistrict.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(senators)
    render(<HelmetProvider><MemoryRouter><GuestRepresentativeLookup /></MemoryRouter></HelmetProvider>)
    const input = screen.getByLabelText('ZIP code')
    fireEvent.change(input, { target: { value: '05401' } })
    fireEvent.submit(input.form)
    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.submit(input.form)
    expect(await screen.findByRole('list')).toBeTruthy()
    expect(services.findMembersForDistrict).toHaveBeenCalledTimes(2)
    expect(sessionStorage.getItem('bw-pending-zip')).toBeNull()
  })

  it('shows the at-large representative and both senators', async () => {
    services.getDistrictFromAddress.mockResolvedValue({ state: 'VT', district: '0' })
    services.findMembersForDistrict.mockResolvedValue([{ bioguideId: 'B001318', name: 'Balint, Becca', chamber: 'house' }, ...senators])
    lookUp('05401')
    const list = await screen.findByRole('list')
    expect(services.findMembersForDistrict).toHaveBeenCalledWith('VT', '0')
    expect(within(list).getAllByRole('link')).toHaveLength(3)
    expect(within(list).getByRole('link', { name: 'Record in 60 seconds: Becca Balint' }).getAttribute('href')).toBe('/politician/B001318-becca-balint/record')
    expect(within(list).getByRole('link', { name: 'Record in 60 seconds: Peter Welch' }).getAttribute('href')).toBe('/politician/W000800-peter-welch/record')
    expect(sessionStorage.getItem('bw-pending-zip')).toBeNull()
  })

  it('shows senators and prefills the address form in a district state', async () => {
    services.getDistrictFromAddress.mockResolvedValue({ state: 'CA', city: 'San Francisco' })
    services.findMembersForDistrict.mockResolvedValue([
      { bioguideId: 'P000145', name: 'Padilla, Alex', chamber: 'senate' },
      { bioguideId: 'S001150', name: 'Schiff, Adam', chamber: 'senate' },
    ])
    lookUp('94110')
    const list = await screen.findByRole('list')
    expect(services.findMembersForDistrict).toHaveBeenCalledWith('CA', null)
    expect(within(list).getAllByRole('link')).toHaveLength(2)
    expect(screen.getByLabelText('City').value).toBe('San Francisco')
    expect(screen.getByLabelText('ZIP code').value).toBe('94110')
  })

  it('shows a recoverable error if the roster fails', async () => {
    services.getDistrictFromAddress.mockResolvedValue({ state: 'CA' })
    services.findMembersForDistrict.mockRejectedValue(new Error('offline'))
    lookUp('94110')
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('looks up the DC delegate without guessing a Senate seat', async () => {
    services.getDistrictFromAddress.mockResolvedValue({ state: 'DC' })
    services.findMembersForDistrict.mockResolvedValue([])
    lookUp('20001')
    await waitFor(() => expect(services.findMembersForDistrict).toHaveBeenCalledWith('DC', '0'))
    expect(screen.queryByRole('list')).toBeNull()
  })
})

it('keeps the full floor schedule off the landing page', () => {
  render(<HelmetProvider><MemoryRouter><Landing /></MemoryRouter></HelmetProvider>)
  expect(screen.queryByRole('region', { name: 'This Week On The Floor' })).toBeNull()
})
