import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const { geocode, members, save, track } = vi.hoisted(() => ({
  geocode: vi.fn(), members: vi.fn(), save: vi.fn(), track: vi.fn(),
}))

vi.mock('../../src/services/district', async (original) => ({
  ...await original(), getCongressionalDistrict: geocode,
}))
vi.mock('../../src/services/myMembers', () => ({ findMembersForDistrict: members }))
vi.mock('../../src/services/userService', () => ({ holdAddress: save, saveUserAddress: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import GuestRepresentativeLookup from '../../src/components/GuestRepresentativeLookup'

const rep = { bioguideId: 'V000081', name: 'Velázquez, Nydia', chamber: 'house' }
const senator = { bioguideId: 'G000555', name: 'Gillibrand, Kirsten', chamber: 'senate' }
const input = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))

function renderGuest() {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[{ pathname: '/find-my-representative',
        state: { zipLookup: { city: 'New York', state: 'NY', zip: '10001' } },
      }]}>
        <GuestRepresentativeLookup />
      </MemoryRouter>
    </HelmetProvider>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
})
afterEach(cleanup)

describe('guest representative lookup', () => {
  it('prefills the ZIP handoff and links the exact House record before offering account creation', async () => {
    geocode.mockResolvedValue({ state: 'NY', district: '7' })
    members.mockResolvedValue([rep, senator])
    renderGuest()
    expect(screen.getByLabelText('ZIP code').value).toBe('10001')
    input('Street address', ' 123 Main St ')
    submit()
    const record = await screen.findByRole('link', { name: 'Record in 60 seconds: Nydia Velázquez' })
    expect(record.getAttribute('href')).toContain('/politician/V000081-')
    expect(geocode).toHaveBeenCalledWith('123 Main St', 'New York', 'NY', '10001')
    expect(members).toHaveBeenCalledWith('NY', '7')
    expect(save).not.toHaveBeenCalled()
    // Counted without saying who or where. The study's own events need an invitation.
    expect(track.mock.calls).toEqual([['lookup_first', { by: 'address', found: 'house' }]])
    const signUp = screen.getByRole('link', { name: 'Create an account to save' })
    fireEvent.click(signUp)
    // Only this sign-up carries the key to the address, and nothing else about it.
    const next = new URL(signUp.href).searchParams.get('next')
    const key = new URLSearchParams(next.split('?')[1]).get('kept')
    expect(next).toBe(`/my-representative?kept=${key}`)
    expect(key).toMatch(/^[a-z0-9]{6,}$/)
    expect(save).toHaveBeenCalledWith({ street: '123 Main St', city: 'New York', state: 'NY', zip: '10001' }, key)
  })

  it('keeps the state the Census found with the address, not the one that was chosen', async () => {
    geocode.mockResolvedValue({ state: 'NJ', district: '8' })
    members.mockResolvedValue([rep, senator])
    renderGuest()
    input('Street address', '1 Observer Hwy')
    submit()
    fireEvent.click(await screen.findByRole('link', { name: 'Create an account to save' }))
    expect(geocode).toHaveBeenCalledWith('1 Observer Hwy', 'New York', 'NY', '10001')
    expect(save).toHaveBeenCalledWith({ street: '1 Observer Hwy', city: 'New York', state: 'NJ', zip: '10001' }, expect.any(String))
  })

  const goBackWith = (zip) => {
    fireEvent.click(screen.getByRole('button', { name: 'Use a ZIP code' }))
    input('ZIP code', zip)
    fireEvent.click(screen.getByRole('button', { name: 'Use a street address' }))
    return ['Street address', 'City', 'State', 'ZIP code'].map(label => screen.getByLabelText(label).value)
  }

  it.each([['10001', 'New York', 'NY'], ['10002', 'New York', 'NY'], ['', 'New York', 'NY'], ['00802', '', '']])('goes on to the street address with ZIP code "%s", without a city and state from another place', (zip, city, state) => {
    renderGuest()
    expect(goBackWith(zip)).toEqual(['', city, state, zip])
  })

  it('keeps the city and state the reader typed, whatever ZIP code comes next', () => {
    renderGuest()
    input('Street address', '1 Main St')
    input('City', 'Christiansted')
    input('State', 'VI')
    expect(goBackWith('00820')).toEqual(['1 Main St', 'Christiansted', 'VI', '00820'])
  })

  it('takes the people of a territory away when the ZIP code is corrected to another one', async () => {
    members.mockResolvedValue([{ bioguideId: 'H001103', name: 'Hernández, Pablo', chamber: 'house' }])
    renderGuest()
    fireEvent.click(screen.getByRole('button', { name: 'Use a ZIP code' }))
    input('ZIP code', '00902')
    submit()
    await screen.findByText('Resident Commissioner')
    expect(members).toHaveBeenCalledWith('PR', '0')
    input('ZIP code', '00802')
    fireEvent.click(screen.getByRole('button', { name: 'Use a street address' }))
    expect(screen.queryByText('Resident Commissioner')).toBeNull()
    expect(screen.getByLabelText('State').value).toBe('')
  })

  it('shows state senators after an unmatched address and explains how to check the district', async () => {
    geocode.mockResolvedValue(null)
    members.mockResolvedValue([senator])
    renderGuest()
    input('Street address', '123 Main St')
    submit()
    await screen.findByText(/couldn’t match this address/)
    expect(members).toHaveBeenCalledWith('NY', null)
    expect(screen.queryByRole('link', { name: 'Create an account to save' })).toBeNull()
  })

  it('handles a district without a House member separately from a geocoder miss', async () => {
    geocode.mockResolvedValue({ state: 'NY', district: '7' })
    members.mockResolvedValue([senator])
    renderGuest()
    input('Street address', '123 Main St')
    submit()
    await screen.findByText(/couldn’t find a current House member/)
    expect(screen.getByText('NY · District 7')).toBeTruthy()
  })

  it('counts nothing when the reader leaves before the answer', async () => {
    let answer
    geocode.mockReturnValue(new Promise((resolve) => { answer = resolve }))
    members.mockResolvedValue([rep, senator])
    const { unmount } = renderGuest()
    input('Street address', '123 Main St')
    submit()
    await waitFor(() => expect(geocode).toHaveBeenCalled())
    unmount()
    answer({ state: 'NY', district: '7' })
    await waitFor(() => expect(members).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(track).not.toHaveBeenCalled()
    expect(localStorage.getItem('bw-lookup-week')).toBeNull()
  })

  it('looks up an at-large delegate and labels the seat correctly', async () => {
    members.mockResolvedValue([{ bioguideId: 'N000147', name: 'Norton, Eleanor Holmes', chamber: 'house' }])
    renderGuest()
    input('State', 'DC')
    submit()
    expect(await screen.findByText('House delegate')).toBeTruthy()
    expect(members).toHaveBeenCalledWith('DC', '0')
    expect(geocode).not.toHaveBeenCalled()
  })
})
