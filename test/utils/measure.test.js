// Value: protects=the count of real people and new accounts, and what a page address may give away;
//   fails_when=a script-made event counts as a person, a returning reader counts as a new account, or a sign-in code leaves the site;
//   why_new=nothing told people from machines, and Vercel's script sends whole addresses; seam=window events + the analytics call
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track, pageview: vi.fn() }))

import { countRealVisit, countSignIn, countSignUp, trimAddress } from '../../src/utils/measure'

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

describe('the address sent with everything that is counted', () => {
  it.each([
    ['/auth/callback?code=SECRET&next=%2Fmy-representative%3Fkept%3Dkey#access_token=x', '/auth/callback'],
    ['/auth?next=%2Fmy-representative%3Fkept%3Dkey', '/auth'],
    ['/bill/119/hr/1?utm_source=tiktok&zip=05401&ref=news', '/bill/119/hr/1?utm_source=tiktok&ref=news'],
    ['/politician/V000081-nydia%20vel%C3%A1zquez', '/politician/V000081-nydia%20vel%C3%A1zquez'],
  ])('%s', (from, to) => {
    const event = { type: 'event', url: `https://www.ballotwatch.io${from}`, payload: { name: 'signed_in' } }
    expect(trimAddress(event)).toEqual({ ...event, url: `https://www.ballotwatch.io${to}` })
  })
})

describe('new accounts and sign-ins', () => {
  const at = (minutes) => new Date(Date.UTC(2026, 11, 25, 12) + minutes * 60000).toISOString()

  it('counts a new email account when it is created, and never an address that already had one', () => {
    const fresh = { identities: [{}], created_at: at(0), confirmation_sent_at: at(0.1) }
    countSignUp(fresh)
    countSignUp({ identities: [{}], created_at: at(0), last_sign_in_at: at(0) }) // no confirmation needed
    expect(track.mock.calls).toEqual([['signed_up', { method: 'email' }], ['signed_up', { method: 'email' }]])
    track.mockReset()
    countSignUp({ ...fresh, identities: [] }) // the account server's answer for a used address
    countSignUp({ ...fresh, confirmation_sent_at: at(30) }) // never confirmed, asked for a second email
    countSignUp({})
    countSignUp(undefined)
    expect(track).not.toHaveBeenCalled()
  })

  it.each([
    ['the first time with Google', { provider_token: 't', user: { created_at: at(0), last_sign_in_at: at(0.2) } }, 'signed_up', 'google'],
    ['with Google again, ten minutes later', { provider_token: 't', user: { created_at: at(0), last_sign_in_at: at(10) } }, 'signed_in', 'google'],
    ['through the confirmation email', { user: { created_at: at(0), confirmed_at: at(0.5), last_sign_in_at: at(0.5) } }, 'signed_in', 'email'],
    ['with a password, right after confirming', { user: { created_at: at(0), confirmed_at: at(10), last_sign_in_at: at(11) } }, 'signed_in', 'email'],
    ['with nothing known', undefined, 'signed_in', 'email'],
  ])('counts a sign-in %s', (_, session, name, method) => {
    countSignIn(session)
    expect(track.mock.calls).toEqual([[name, { method }]])
  })
})
