import '@testing-library/jest-dom/vitest'
// Value: protects=under the profile picture somebody finds who they are and who represents them, and nobody else's;
//   fails_when=the panel names another account's address or people, people of an address that has changed or of a Congress that has
//     ended, or a letter in the picture that is not theirs;
//   why_new=the panel is new (founder, December 27, 2026: "it should open a little bit of a panel at the bottom with settings, your
//     actual profile info, and everything else"); seam=AuthContext, localStorage
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'

const auth = vi.hoisted(() => ({ user: null }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({ user: auth.user, loading: false, signOut: vi.fn() }) }))

import PlatformNav from '../../src/components/PlatformNav'
import { saveRepresentatives, saveUserAddress } from '../../src/services/userService'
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

const keep = (owner, congress = seatedCongress()) => saveRepresentatives({ people: PEOPLE, congress, state: 'WA', district: '7' }, HOME, owner)

afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

describe('the panel under the profile picture', () => {
  it('says who the reader is, where they vote and who represents them', () => {
    saveUserAddress(HOME, 'anna')
    keep('anna')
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
    keep('ben')
    const panel = openPanel({ id: 'anna', email: 'anna@example.com' })
    expect(panel.querySelector('.account-who')).toHaveTextContent(/^Aanna@example\.com$/)
    expect(rows(panel)).toEqual([['Add your address', '/my-representative']])
  })

  it('names them as soon as a lookup has finished, and nobody any more after another tab has saved another address', () => {
    saveUserAddress(HOME, 'anna')
    keep('anna', seatedCongress() - 1)
    const panel = openPanel(ANNA)
    expect(rows(panel)).toEqual([['Change address Seattle, WA', '/my-representative#address']])
    // A lookup in the same tab finishes.
    act(() => { keep('anna') })
    expect(rows(panel)).toHaveLength(3)
    saveUserAddress({ ...HOME, city: 'Tacoma' }, 'anna')
    act(() => { window.dispatchEvent(new StorageEvent('storage')) })
    expect(rows(panel)).toEqual([['Change address Tacoma, WA', '/my-representative#address']])
  })

  it('names nobody any more when a new Congress begins while it is open', () => {
    vi.useFakeTimers({ now: new Date('2027-01-03T16:59:00Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    saveUserAddress(HOME, 'anna')
    keep('anna', 119)
    const panel = openPanel(ANNA)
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
