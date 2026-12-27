import '@testing-library/jest-dom/vitest'
// Value: protects=under the profile picture somebody finds who they are and who represents them, and nobody else's;
//   fails_when=the panel names another account's address or people, people of an address that has changed or of a Congress that has
//     ended, or a letter in the picture that is not theirs;
//   why_new=the panel is new (founder, December 27, 2026: "it should open a little bit of a panel at the bottom with settings, your
//     actual profile info, and everything else"); seam=AuthContext, localStorage
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'

const auth = vi.hoisted(() => ({ user: null }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: auth.user, loading: false, signOut: vi.fn() }) }))

import PlatformNav from '../../src/components/PlatformNav'
import { clearUserAddress, getRepresentatives, saveRepresentatives, saveUserAddress } from '../../src/services/userService'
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

afterEach(() => { cleanup(); localStorage.clear() })

describe('the panel under the profile picture', () => {
  it('says who the reader is, where they vote and who represents them', () => {
    saveUserAddress(HOME, 'anna')
    saveRepresentatives(PEOPLE, seatedCongress(), 'anna')
    const panel = openPanel(ANNA)
    expect(panel.querySelector('.account-who')).toHaveTextContent('AEAnna Exampleanna@example.com')
    expect(rows(panel)).toEqual([
      ['Pramila Jayapal Representative, Washington-7', '/politician/J000298-pramila-jayapal'],
      ['Angus S. King Jr. Senator, Washington', '/politician/K000383-angus-king'],
      ['Change address Seattle, WA', '/my-representative#address'],
    ])
    fireEvent.click(screen.getByText('Change address'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByTestId('where')).toHaveTextContent('/my-representative#address')
  })

  it('asks for an address while there is none, and names nobody of another account', () => {
    saveUserAddress(HOME, 'ben')
    saveRepresentatives(PEOPLE, seatedCongress(), 'ben')
    const panel = openPanel({ id: 'anna', email: 'anna@example.com' })
    expect(panel.querySelector('.account-who')).toHaveTextContent(/^Aanna@example\.com$/)
    expect(rows(panel)).toEqual([['Add your address', '/my-representative']])
  })

  it('names nobody any more after another address, after "Clear", or in another Congress', () => {
    saveUserAddress(HOME, 'anna')
    saveRepresentatives(PEOPLE, 119, 'anna')
    expect(getRepresentatives(119, 'anna').map(({ name }) => name)).toEqual(['Jayapal, Pramila', 'King, Angus S., Jr.'])
    expect(getRepresentatives(120, 'anna')).toEqual([])
    saveUserAddress({ ...HOME, zip: '98102' }, 'anna')
    expect(getRepresentatives(119, 'anna')).toEqual([])
    saveRepresentatives(PEOPLE, 119, 'anna')
    clearUserAddress('anna')
    expect(getRepresentatives(119, 'anna')).toEqual([])
    // A lookup that ends after "Clear" stores nobody either.
    saveRepresentatives(PEOPLE, 119, 'anna')
    expect(getRepresentatives(119, 'anna')).toEqual([])
  })
})

describe('the letters in the picture', () => {
  it.each([
    ['Anna Example', 'AE'], ['  Anna  Maria  de la Example ', 'AE'], ['Angus S. King Jr.', 'AK'], ['Cher', 'C'], ['Élodie Ünal', 'ÉÜ'], ['李 小龍', '李小'],
  ])('%s: %s', (full_name, letters) => expect(initialsOf({ email: 'x@example.com', user_metadata: { full_name } })).toBe(letters))
  it.each([['anna@example.com', 'A'], ['_7up@example.com', '7'], [undefined, '']])('without a name, of the email address %s: %s', (email, letter) => expect(initialsOf({ email, user_metadata: {} })).toBe(letter))
})
