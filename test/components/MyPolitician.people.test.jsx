import '@testing-library/jest-dom/vitest'
// Value: protects=My reps, the first page after signing in, shows the people first and keeps every way to change the address;
//   fails_when=the form stands over the people again, or cannot be opened, or closes over a message about the address;
//   why_new=the form used to fill the first screen; seam=services
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const mocks = vi.hoisted(() => ({ house: vi.fn(), senators: vi.fn(), geocode: vi.fn(), address: vi.fn(), favorites: vi.fn(), save: vi.fn(), clear: vi.fn() }))
vi.mock('../../src/services/district', async (original) => ({ ...await original(), memberListNote: () => '', getHouseRepForDistrict: mocks.house, getSenatorsForState: mocks.senators, getCongressionalDistrict: mocks.geocode }))
vi.mock('../../src/services/memberTerms', () => ({ getServices: async () => new Map() }))
vi.mock('../../src/services/userService', () => ({ getUserAddress: mocks.address, getFavorites: mocks.favorites, saveUserAddress: mocks.save, clearUserAddress: mocks.clear, saveRepresentatives: vi.fn(), holdAddress: vi.fn(), isFavorite: () => false, toggleFavorite: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track: vi.fn() }))
import MyPolitician from '../../src/components/MyPolitician'

const HOME = { street: '1 Main St', city: 'Seattle', state: 'WA', zip: '98101' }
const show = () => render(<HelmetProvider><MemoryRouter><MyPolitician /></MemoryRouter></HelmetProvider>)
const panel = () => document.querySelector('details.address-change')

beforeEach(() => {
  Object.values(mocks).forEach((f) => f.mockReset())
  mocks.favorites.mockReturnValue([])
  mocks.address.mockReturnValue(HOME)
  mocks.geocode.mockResolvedValue({ state: 'WA', district: '7' })
  mocks.house.mockResolvedValue({ bioguideId: 'J000298', name: 'Jayapal, Pramila', chamber: 'house', state: 'WA', district: '7', party: 'Democratic' })
  mocks.senators.mockResolvedValue([{ bioguideId: 'C000127', name: 'Cantwell, Maria', chamber: 'senate', state: 'WA', party: 'Democratic' }])
  vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('My reps', () => {
  it('opens with the people, and keeps the address behind one word', async () => {
    show()
    expect(await screen.findByRole('heading', { level: 3, name: 'Pramila Jayapal' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your Representatives')
    expect(document.querySelector('.page-header')).toHaveTextContent('1 Main St, Seattle, WA 98101')
    expect(panel()).not.toHaveAttribute('open')
    expect(panel().querySelector('summary')).toHaveTextContent('Change address')
    // Everything the form had is still in it.
    expect(panel().querySelector('#street, [name="street"]')).not.toBeNull()
    expect(panel().querySelector('button[type="submit"]')).not.toBeNull()
  })

  it('is the form while there is no address', () => {
    mocks.address.mockReturnValue(null)
    show()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Find Your Representatives')
    expect(panel()).toBeNull()
    expect(screen.getByLabelText(/Street/)).toBeVisible()
  })

  it('opens the form when the address leads nowhere, so the message is next to what it is about', async () => {
    mocks.geocode.mockRejectedValue(new Error('no match'))
    show()
    await waitFor(() => expect(document.querySelector('.error-message')).not.toBeNull())
    const message = document.querySelector('.error-message')
    const closed = message.closest('details:not([open])')
    expect(closed).toBeNull()
  })

  it('closes the form over a lookup, and keeps it open while something is missing, however often it is sent', async () => {
    show()
    await screen.findByRole('heading', { level: 3, name: 'Pramila Jayapal' })
    fireEvent.click(screen.getByText('Change address'))
    panel().setAttribute('open', '') // jsdom does not toggle <details>
    const street = panel().querySelector('[name="street"]')
    fireEvent.change(street, { target: { name: 'street', value: '' } })
    for (const _ of [1, 2]) {
      fireEvent.submit(panel().querySelector('form'))
      expect(panel()).toHaveAttribute('open')
      expect(panel().querySelector('.error-message')).toHaveTextContent('Enter your street address')
    }
    fireEvent.change(street, { target: { name: 'street', value: '2 Main St' } })
    fireEvent.submit(panel().querySelector('form'))
    expect(await screen.findByRole('heading', { level: 3, name: 'Pramila Jayapal' })).toBeInTheDocument()
    expect(panel()).not.toHaveAttribute('open')
    expect(document.querySelector('.page-header')).toHaveTextContent('2 Main St, Seattle, WA 98101')
  })

  it('goes back to the form when the address is cleared', async () => {
    show()
    await screen.findByRole('heading', { level: 3, name: 'Pramila Jayapal' })
    fireEvent.click(screen.getByText('Change address'))
    fireEvent.click(screen.getByRole('button', { name: /Clear/, hidden: true }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Find Your Representatives'))
    expect(mocks.clear).toHaveBeenCalledTimes(1)
  })
})
