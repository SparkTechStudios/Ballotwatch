// Value: protects=the next person at a shared computer from seeing the address of someone who never finished signing up;
//   fails_when=an unfinished sign-up makes the address readable by public pages or by the next account, or it is lost after signing up;
//   why_new=the address lookup is public again; seam=localStorage
import { globSync, readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimHeldAddress, clearUserAddress, getUserAddress, holdAddress, saveUserAddress } from '../../src/services/userService'

const address = { street: '1 Main St', city: 'Burlington', state: 'VT', zip: '05401' }
const mine = '/my-representative?kept=mine'
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear() })

describe('an address waiting for an account', () => {
  it('is not the saved address until its own sign-up is finished', () => {
    holdAddress(address, 'mine')
    expect(getUserAddress()).toBeNull()
    claimHeldAddress(mine)
    expect(getUserAddress()).toEqual(address)
    expect(localStorage.getItem('bw-pending-address')).toBeNull()
  })

  it.each([undefined, '/my-representative', '/bills?kept=', '/my-representative?kept=other'])('is thrown away when somebody signs in without its key (%s)', (next) => {
    saveUserAddress({ ...address, street: '2 Main St' })
    holdAddress(address, 'mine')
    claimHeldAddress(next)
    expect(getUserAddress().street).toBe('2 Main St')
    expect(localStorage.getItem('bw-pending-address')).toBeNull()
    claimHeldAddress(mine)
    expect(getUserAddress().street).toBe('2 Main St')
  })

  it('never undoes an address saved or cleared after it', () => {
    holdAddress(address, 'mine')
    saveUserAddress({ ...address, street: '2 Main St' })
    claimHeldAddress(mine)
    expect(getUserAddress().street).toBe('2 Main St')
    holdAddress(address, 'mine')
    clearUserAddress()
    claimHeldAddress(mine)
    expect(getUserAddress()).toBeNull()
  })

  it('stays when a lookup that began before it ends after it', () => {
    vi.useFakeTimers()
    const asked = Date.now()
    vi.advanceTimersByTime(3000)
    holdAddress(address, 'mine')
    saveUserAddress({ ...address, street: '2 Main St' }, asked)
    expect(getUserAddress()).toBeNull()
    claimHeldAddress(mine)
    expect(getUserAddress()).toEqual(address)
    // Asked after it, the newer one wins as before.
    holdAddress(address, 'mine')
    vi.advanceTimersByTime(3000)
    saveUserAddress({ ...address, street: '3 Main St' }, Date.now())
    claimHeldAddress(mine)
    expect(getUserAddress().street).toBe('3 Main St')
  })

  it('is dropped after 30 minutes, and leaves an address already saved alone', () => {
    vi.useFakeTimers()
    saveUserAddress({ ...address, street: '2 Main St' })
    holdAddress(address, 'mine')
    vi.advanceTimersByTime(31 * 60 * 1000)
    claimHeldAddress(mine)
    expect(getUserAddress().street).toBe('2 Main St')
    expect(localStorage.getItem('bw-pending-address')).toBeNull()
  })

  it('is claimed only where a sign-in is completed, never because a session exists', () => {
    const callers = globSync('src/**/*.{js,jsx}').filter((file) => /claimHeldAddress\(/.test(readFileSync(file, 'utf8')))
    expect(callers.sort()).toEqual(['src/components/Auth.jsx', 'src/components/AuthCallback.jsx'])
  })

  it('does not throw when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => { holdAddress(address, 'mine'); claimHeldAddress(mine); saveUserAddress(address) }).not.toThrow()
  })
})
