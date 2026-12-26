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

  const addressForm = () => ['Street address', 'City', 'State', 'ZIP code'].map(label => screen.getByLabelText(label).value)
  const typeAddress = (street, city, state) => {
    input('Street address', street)
    input('City', city)
    input('State', state)
    fireEvent.click(screen.getByRole('button', { name: 'Use a ZIP code' }))
  }
  const toAddress = () => fireEvent.click(screen.getByRole('button', { name: 'Use a street address' }))

  it.each(['00901', '10001', ''])('keeps the address the reader typed when they come back from the ZIP field with "%s"', (zip) => {
    renderGuest()
    typeAddress('1 Calle Fortaleza', 'San Juan', 'PR')
    input('ZIP code', zip)
    toAddress()
    expect(addressForm()).toEqual(['1 Calle Fortaleza', 'San Juan', 'PR', zip])
  })

  // The ZIP service has no territories, so nothing was filled in for them before either.
  it.each([
    ['names the delegate of a territory', async () => [{ bioguideId: 'H001103', name: 'Hernández, Pablo', chamber: 'house' }], 'Resident Commissioner'],
    ['cannot load the members', async () => { throw new Error('503') }, 'We could not load your representatives. Please try again.'],
  ])('keeps the address the reader typed when a ZIP code %s', async (_what, answer, shown) => {
    members.mockImplementation(answer)
    renderGuest()
    typeAddress('1 Calle Fortaleza', 'San Juan', 'PR')
    input('ZIP code', '00901')
    submit()
    await screen.findByText(shown)
    expect(members).toHaveBeenCalledWith('PR', '0')
    toAddress()
    expect(addressForm()).toEqual(['1 Calle Fortaleza', 'San Juan', 'PR', '00901'])
  })

  it.each([['00802', 0], ['10001', 0], ['00902', 1], ['', 1]])('goes on from a Puerto Rico ZIP code with "%s" without a delegate of another place', async (zip, delegates) => {
    members.mockResolvedValue([{ bioguideId: 'H001103', name: 'Hernández, Pablo', chamber: 'house' }])
    renderGuest()
    typeAddress('', '', '')
    input('ZIP code', '00901')
    submit()
    await screen.findByText('Resident Commissioner')
    input('ZIP code', zip)
    toAddress()
    expect(screen.queryAllByText('Resident Commissioner')).toHaveLength(delegates)
    expect(addressForm()).toEqual(['', '', '', zip])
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
