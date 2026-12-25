// Value: protects=the next person at a shared computer from seeing the address of someone who never finished signing up;
//   fails_when=an unfinished sign-up makes the address readable by public pages, or it is lost after signing in;
//   why_new=the address lookup is public again; seam=localStorage
import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimHeldAddress, getUserAddress, holdAddress, saveUserAddress } from '../../src/services/userService'

const address = { street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' }
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear() })

describe('an address waiting for an account', () => {
  it('is not the saved address until My Representatives takes it', () => {
    holdAddress(address)
    expect(getUserAddress()).toBeNull()
    claimHeldAddress()
    expect(getUserAddress()).toEqual(address)
    expect(localStorage.getItem('bw-pending-address')).toBeNull()
  })

  it('is dropped after 30 minutes, and leaves an address already saved alone', () => {
    vi.useFakeTimers()
    saveUserAddress({ ...address, street: '2 Main St' })
    holdAddress(address)
    vi.advanceTimersByTime(31 * 60 * 1000)
    claimHeldAddress()
    expect(getUserAddress().street).toBe('2 Main St')
    expect(localStorage.getItem('bw-pending-address')).toBeNull()
  })

  it('does not throw when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => { holdAddress(address); claimHeldAddress(); saveUserAddress(address) }).not.toThrow()
  })
})
