// Value: protects=a ZIP typed on the home page reaching the lookup without ever being in a URL;
//   fails_when=a browser that blocks storage opens an empty lookup, or a used ZIP comes back;
//   why_new=the ZIP field is on the home page again; seam=sessionStorage
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetZip, pendingZip, rememberZip } from '../../src/services/lookupZip.js'

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); forgetZip(); sessionStorage.clear() })

describe('lookupZip', () => {
  it('hands the ZIP over once, for 30 minutes', () => {
    vi.useFakeTimers()
    rememberZip('05401')
    expect(pendingZip()).toBe('05401')
    vi.advanceTimersByTime(31 * 60 * 1000)
    expect(pendingZip()).toBe('')
    rememberZip('05401')
    forgetZip()
    expect(pendingZip()).toBe('')
  })

  it('still hands it over when the browser blocks storage', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('QuotaExceededError') })
    rememberZip('05401')
    expect(pendingZip()).toBe('05401')
    forgetZip()
    expect(pendingZip()).toBe('')
  })
})
