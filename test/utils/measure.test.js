// Value: protects=the count of real people, when most page views are automated;
//   fails_when=a script-made event counts as a person, or one person counts twice; why_new=nothing told the two apart; seam=window events
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import { countRealVisit, countSignIn } from '../../src/utils/measure'

beforeEach(() => track.mockReset())
afterEach(() => vi.restoreAllMocks())

describe('real visits', () => {
  it('counts the first real input once, and never one made by a script', () => {
    const add = vi.spyOn(window, 'addEventListener')
    const stop = countRealVisit()
    const listeners = add.mock.calls.filter(([type]) => ['pointermove', 'pointerdown', 'wheel', 'keydown'].includes(type))
    expect(listeners.map(([type]) => type)).toEqual(['pointermove', 'pointerdown', 'wheel', 'keydown'])
    window.dispatchEvent(new Event('pointermove'))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(track).not.toHaveBeenCalled()
    const remove = vi.spyOn(window, 'removeEventListener')
    listeners[1][1]({ isTrusted: true })
    expect(track.mock.calls).toEqual([['real_visit', undefined]])
    expect(remove).toHaveBeenCalledTimes(4)
    stop()
  })
})

describe('sign-ins', () => {
  const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString()
  it.each([
    [{ confirmed_at: ago(1), app_metadata: { provider: 'google' } }, 'signed_up', 'google'],
    [{ email_confirmed_at: ago(59), app_metadata: { provider: 'email' } }, 'signed_up', 'email'],
    [{ confirmed_at: ago(61) }, 'signed_in', 'email'],
    [undefined, 'signed_in', 'email'],
  ])('tells a new account from a returning one', (user, name, method) => {
    countSignIn(user)
    expect(track.mock.calls).toEqual([[name, { method }]])
  })
})
