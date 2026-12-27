import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StrictMode } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

// REGRESSION: /my-representative kept its own at-large list that still
// included Montana. When the Census match failed for a Montana address, the
// page fell back to district "0" and asked for a House member who does not
// exist. Montana has had two districts since 2023; the list now comes from
// shared/atLargeStates.js.

const { district, user } = vi.hoisted(() => ({
  district: {
    getHouseRepForDistrict: vi.fn(),
    getSenatorsForState: vi.fn(),
    getCongressionalDistrict: vi.fn(),
  },
  user: {
    saveUserAddress: vi.fn(),
    getUserAddress: vi.fn(),
    clearUserAddress: vi.fn(),
    saveRepresentatives: vi.fn(),
    getFavorites: vi.fn(() => []),
    isFavorite: vi.fn(() => false),
    toggleFavorite: vi.fn(),
  },
}))
vi.mock('../../src/services/district', async (importOriginal) => ({ ...(await importOriginal()), ...district }))
vi.mock('../../src/services/userService', () => user)

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import MyPolitician from '../../src/components/MyPolitician'

const sens = [
  { bioguideId: 'S1', name: 'One, Sen', chamber: 'senate', party: 'R', state: 'X' },
  { bioguideId: 'S2', name: 'Two, Sen', chamber: 'senate', party: 'R', state: 'X' },
]

beforeEach(() => {
  Object.values(district).forEach((f) => f.mockReset())
  track.mockReset()
  localStorage.clear()
  district.getSenatorsForState.mockResolvedValue(sens)
  district.getHouseRepForDistrict.mockResolvedValue({ bioguideId: 'H1', name: 'Rep, House', chamber: 'house', party: 'R' })
})
afterEach(cleanup)

const renderWithSaved = (address) => {
  user.getUserAddress.mockReturnValue(address)
  return render(<HelmetProvider><MemoryRouter><MyPolitician /></MemoryRouter></HelmetProvider>)
}

describe('MyPolitician — the saved address', () => {
  it('is only read when the page opens, and written when the reader submits one', async () => {
    district.getCongressionalDistrict.mockResolvedValue({ state: 'VT', district: '0' })
    user.saveUserAddress.mockClear()
    const { container } = renderWithSaved({ street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' })
    await waitFor(() => expect(district.getSenatorsForState).toHaveBeenCalledWith('VT'))
    expect(user.saveUserAddress).not.toHaveBeenCalled()
    await waitFor(() => expect(container.querySelector('form button[type="submit"]').disabled).toBe(false))
    await waitFor(() => expect(track).toHaveBeenLastCalledWith('lookup_first', { by: 'saved', found: 'house' }))
    fireEvent.submit(container.querySelector('form'))
    expect(user.saveUserAddress).toHaveBeenCalledWith({ street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' }, undefined)
    await waitFor(() => expect(track).toHaveBeenLastCalledWith('lookup_again', { by: 'address', found: 'house' }))
  })
})

// Value: protects=the count of lookups, and a cleared address staying cleared;
//   fails_when=one lookup counts twice, or one that was cleared still shows and counts; why_new=the page kept no track of which lookup was running; seam=page
describe('MyPolitician — a lookup that is still running', () => {
  const saved = { street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' }

  it('counts once when React starts the page twice', async () => {
    district.getCongressionalDistrict.mockResolvedValue({ state: 'VT', district: '0' })
    user.getUserAddress.mockReturnValue(saved)
    render(<StrictMode><HelmetProvider><MemoryRouter><MyPolitician /></MemoryRouter></HelmetProvider></StrictMode>)
    await screen.findByRole('heading', { name: 'Your Representatives' })
    await waitFor(() => expect(track).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(track.mock.calls).toEqual([['lookup_first', { by: 'saved', found: 'house' }]])
  })

  it('counts a delegate as one, as the other lookups do', async () => {
    district.getCongressionalDistrict.mockResolvedValue({ state: 'DC', district: '98' })
    renderWithSaved({ street: '1 Main St', city: 'Washington', state: 'DC', zip: '20001' })
    await waitFor(() => expect(track.mock.calls).toEqual([['lookup_first', { by: 'saved', found: 'delegate' }]]))
  })

  it('looks for no senators where a place has none, also when the Census finds no match', async () => {
    district.getCongressionalDistrict.mockResolvedValue(null)
    district.getSenatorsForState.mockResolvedValue([])
    const { container } = renderWithSaved({ street: '1 Calle Fortaleza', city: 'San Juan', state: 'PR', zip: '00901' })
    await screen.findByRole('heading', { name: 'Your Representatives' })
    await waitFor(() => expect(track.mock.calls).toEqual([['lookup_first', { by: 'saved', found: 'delegate' }]]))
    expect(district.getHouseRepForDistrict).toHaveBeenCalledWith('PR', '0')
    const select = container.querySelector('select[name="state"]')
    expect(select.value).toBe('PR')
    expect(container.textContent).not.toMatch(/No senators found|U\.S\. Senate/)
    // What is typed for the next lookup changes nothing about this one.
    fireEvent.change(select, { target: { name: 'state', value: 'OR' } })
    expect(container.textContent).toContain('Representing 1 Calle Fortaleza, San Juan, PR 00901')
    expect(container.textContent).not.toMatch(/No senators found|U\.S\. Senate/)
  })

  it.each([
    ['DC', '82001'], ['PR', '82001'], ['PR', ''], ['DC', '20001'],
  ])('names no delegate of %s for a street the Census misses when the ZIP code is "%s"', async (state, zip) => {
    district.getCongressionalDistrict.mockResolvedValue(null)
    district.getSenatorsForState.mockResolvedValue([])
    renderWithSaved({ street: '2001 Capitol Ave', city: 'Cheyenne', state, zip })
    await screen.findByText(/We couldn't determine your House district from your address/)
    await waitFor(() => expect(track.mock.calls.map(([name]) => name)).toEqual(['lookup_no_match']))
    expect(district.getHouseRepForDistrict).not.toHaveBeenCalled()
  })

  it('goes by the state the Census gives, and says so', async () => {
    district.getCongressionalDistrict.mockResolvedValue({ state: 'DC', district: '0' })
    district.getSenatorsForState.mockResolvedValue([])
    const { container } = renderWithSaved({ street: '1 Eastern Ave', city: 'Takoma Park', state: 'MD', zip: '20012' })
    await screen.findByText('Representing 1 Eastern Ave, Takoma Park, DC 20012')
    expect(container.textContent).not.toMatch(/No senators found|U\.S\. Senate/)
  })

  it('says it when nobody is in office, and when the list did not load', async () => {
    district.getCongressionalDistrict.mockResolvedValue({ state: 'DC', district: '0' })
    district.getHouseRepForDistrict.mockResolvedValue(null)
    district.getSenatorsForState.mockResolvedValue([])
    renderWithSaved({ street: '1 Main St', city: 'Washington', state: 'DC', zip: '20001' })
    await screen.findByText(/We found nobody in office for this address/)
    expect(track.mock.calls.map(([name]) => name)).toEqual(['lookup_no_match'])
    cleanup()
    track.mockReset()
    district.getHouseRepForDistrict.mockRejectedValue(new Error('504'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    renderWithSaved({ street: '1 Main St', city: 'Washington', state: 'DC', zip: '20001' })
    await screen.findByText('We could not load your representatives. Please try again.')
    expect(track.mock.calls.map(([name]) => name)).toEqual(['lookup_error'])
    cleanup()
    // The list is also read before the district is looked up.
    district.getCongressionalDistrict.mockRejectedValue(new Error('504'))
    renderWithSaved({ street: '1 Main St', city: 'Washington', state: 'DC', zip: '20001' })
    await screen.findByText('We could not load your representatives. Please try again.')
  })

  it('shows and counts nothing after the address is cleared', async () => {
    let answer
    district.getCongressionalDistrict.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    const { container } = renderWithSaved(saved)
    expect(container.querySelector('form button[type="submit"]').textContent).toBe('Finding')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    answer({ state: 'VT', district: '0' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(district.getSenatorsForState).not.toHaveBeenCalled()
    expect(container.querySelector('.representatives-results, .loading-container')).toBeNull()
    expect(container.querySelector('form button[type="submit"]').textContent).not.toBe('Finding')
    expect(track).not.toHaveBeenCalled()
  })
})

describe('MyPolitician — Montana is not at-large', () => {
  it('uses the Census district for a Montana street address', async () => {
    district.getCongressionalDistrict.mockResolvedValue({ state: 'MT', district: '2' })
    renderWithSaved({ street: '315 N 24th St', city: 'Billings', state: 'MT', zip: '59101' })
    await waitFor(() => expect(district.getHouseRepForDistrict).toHaveBeenCalledWith('MT', '2'))
  })

  it('does not fall back to an at-large seat when the Montana match fails', async () => {
    district.getCongressionalDistrict.mockResolvedValue(null)
    renderWithSaved({ street: '1 Nowhere Rd', city: 'Missoula', state: 'MT', zip: '59801' })
    await waitFor(() => expect(district.getSenatorsForState).toHaveBeenCalledWith('MT'))
    expect(district.getHouseRepForDistrict).not.toHaveBeenCalled()
  })

  it('still falls back to the at-large seat for Wyoming', async () => {
    district.getCongressionalDistrict.mockResolvedValue(null)
    renderWithSaved({ street: '1 Nowhere Rd', city: 'Cheyenne', state: 'WY', zip: '82001' })
    await waitFor(() => expect(district.getHouseRepForDistrict).toHaveBeenCalledWith('WY', '0'))
    expect(district.getSenatorsForState).toHaveBeenCalledWith('WY')
  })
})
