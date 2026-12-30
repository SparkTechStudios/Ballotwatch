import '@testing-library/jest-dom/vitest'
// Value: protects=under the profile picture somebody finds who they are and who represents them, and nobody else's;
//   fails_when=the panel names another account's address or people, people of an address that has changed or of a Congress that has
//     ended, a former member, or a letter in the picture that is not theirs;
//   why_new=the panel is new (founder, December 27, 2026: "it should open a little bit of a panel at the bottom with settings, your
//     actual profile info, and everything else"); seam=AuthContext, localStorage
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const auth = vi.hoisted(() => ({ user: null }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: auth.user, loading: false, signOut: vi.fn() }) }))
// The list of members, as it is now.
const list = vi.hoisted(() => ({ house: vi.fn(), senators: vi.fn(), geocode: vi.fn() }))
vi.mock('../../src/services/district', async (original) => ({ ...await original(), getHouseRepForDistrict: list.house, getSenatorsForState: list.senators, getCongressionalDistrict: list.geocode }))

import MyPolitician from '../../src/components/MyPolitician'
import PlatformNav from '../../src/components/PlatformNav'
import { saveSeat, saveUserAddress } from '../../src/services/userService'
import { initialsOf } from '../../src/utils/initialsOf'
import { seatedCongress } from '../../shared/censusVintage.js'

const ANNA = { id: 'anna', email: 'anna@example.com', user_metadata: { full_name: 'Anna Example' } }
const HOME = { street: '12 Elm St', city: 'Seattle', state: 'WA', zip: '98101' }
const PEOPLE = [
  { bioguideId: 'J000298', name: 'Jayapal, Pramila', chamber: 'house', state: 'WA', district: 7, party: 'Democratic', imageUrl: 'x' },
  { bioguideId: 'K000383', name: 'King, Angus S., Jr.', chamber: 'senate', state: 'Washington', party: 'Independent' },
]
const Where = () => { const { pathname, hash } = useLocation(); return <output data-testid="where">{pathname + hash}</output> }
const openPanel = (user) => {
  auth.user = user
  render(<MemoryRouter initialEntries={['/bills']}><PlatformNav /><Where /></MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Your account' }))
  return screen.getByRole('dialog')
}
const rows = (panel) => [...panel.querySelectorAll('.account-part:first-of-type .account-row')].map((row) => [row.textContent, row.getAttribute('href')])

const keep = (owner, congress = seatedCongress()) => saveSeat({ congress, state: 'WA', district: '7' }, HOME, owner)

beforeEach(() => { list.house.mockReset().mockResolvedValue(PEOPLE[0]); list.senators.mockReset().mockResolvedValue([PEOPLE[1]]) })

afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

describe('the panel under the profile picture', () => {
  it('says who the reader is, where they vote and who represents them', async () => {
    saveUserAddress(HOME, 'anna')
    keep('anna')
    const panel = openPanel(ANNA)
    expect(panel.querySelector('.account-who')).toHaveTextContent('AEAnna Exampleanna@example.com')
    // Their names come from the list of members, which takes a moment.
    expect(screen.getByRole('status', { name: 'Reading who represents you' })).toBeInTheDocument()
    await waitFor(() => expect(rows(panel)).toHaveLength(3))
    expect(list.house).toHaveBeenCalledWith('WA', '7')
    expect(list.senators).toHaveBeenCalledWith('WA')
    expect(rows(panel)).toEqual([
      ['Pramila Jayapal Representative, Washington-7', '/politician/J000298-pramila-jayapal'],
      ['Angus S. King Jr. Senator, Washington', '/politician/K000383-angus-king'],
      ['Change address Seattle, WA', '/my-representative#address'],
    ])
    fireEvent.click(screen.getByText('Change address'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('/my-representative#address')
  })

  it('leads to the form with the address in it, and looks nobody up before it is sent', async () => {
    saveUserAddress(HOME, 'anna')
    list.geocode.mockResolvedValue({ state: 'WA', district: '7' })
    auth.user = ANNA
    render(<HelmetProvider><MemoryRouter initialEntries={['/bills']}><PlatformNav /><Routes><Route path="/my-representative" element={<MyPolitician />} /><Route path="*" element={null} /></Routes></MemoryRouter></HelmetProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Your account' }))
    fireEvent.click(screen.getByText('Change address'))
    expect(document.querySelector('#street')).toHaveValue('12 Elm St')
    expect(list.geocode).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Find my reps' }))
    await waitFor(() => expect(list.geocode).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole('heading', { level: 3, name: 'Pramila Jayapal' })).toBeInTheDocument()
  })

  it('asks for an address while there is none, and names nobody of another account', () => {
    saveUserAddress(HOME, 'ben')
    keep('ben')
    const panel = openPanel({ id: 'anna', email: 'anna@example.com' })
    expect(panel.querySelector('.account-who')).toHaveTextContent(/^Aanna@example\.com$/)
    expect(rows(panel)).toEqual([['Add your address', '/my-representative']])
  })

  it('names them as soon as a lookup has finished, and nobody any more after another tab has saved another address', async () => {
    saveUserAddress(HOME, 'anna')
    keep('anna', seatedCongress() - 1)
    const panel = openPanel(ANNA)
    expect(rows(panel)).toEqual([['Change address Seattle, WA', '/my-representative#address']])
    // A lookup in the same tab finishes.
    act(() => { keep('anna') })
    await waitFor(() => expect(rows(panel)).toHaveLength(3))
    saveUserAddress({ ...HOME, city: 'Tacoma' }, 'anna')
    act(() => { window.dispatchEvent(new StorageEvent('storage')) })
    expect(rows(panel)).toEqual([['Change address Tacoma, WA', '/my-representative#address']])
    expect(screen.queryByRole('status', { name: 'Reading who represents you' })).toBeNull()
  })

  it('names whoever holds the seat by now, and nobody when the list cannot be read', async () => {
    saveUserAddress(HOME, 'anna')
    keep('anna')
    list.house.mockResolvedValue({ ...PEOPLE[0], bioguideId: 'N000001', name: 'Newcomer, Nora' })
    const panel = openPanel(ANNA)
    await waitFor(() => expect(rows(panel)[0][0]).toBe('Nora Newcomer Representative, Washington-7'))
    cleanup()
    list.senators.mockRejectedValue(new Error('down'))
    const again = openPanel(ANNA)
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Reading who represents you' })).toBeNull())
    expect(rows(again)).toEqual([['Change address Seattle, WA', '/my-representative#address']])
  })

  it('names nobody any more when a new Congress begins while it is open', async () => {
    vi.useFakeTimers({ now: new Date('2027-01-03T16:59:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    saveUserAddress(HOME, 'anna')
    keep('anna', 119)
    const panel = openPanel(ANNA)
    await act(async () => { await vi.advanceTimersByTimeAsync(10) })
    expect(rows(panel)).toHaveLength(3)
    act(() => { vi.advanceTimersByTime(2 * 60 * 1000) })
    expect(rows(panel)).toEqual([['Change address Seattle, WA', '/my-representative#address']])
  })
})

describe('the letters in the picture', () => {
  it.each([
    ['Anna Example', 'AE'], ['  Anna  Maria  de la Example ', 'AE'], ['Angus S. King Jr.', 'AK'], ['Cher', 'C'], ['Élodie Ünal', 'ÉÜ'], ['李 小龍', '李小'],
  ])('%s: %s', (full_name, letters) => expect(initialsOf({ email: 'x@example.com', user_metadata: { full_name } })).toBe(letters))
  it.each([['anna@example.com', 'A'], ['_7up@example.com', '7'], [undefined, '']])('without a name, of the email address %s: %s', (email, letter) => expect(initialsOf({ email, user_metadata: {} })).toBe(letter))
})
