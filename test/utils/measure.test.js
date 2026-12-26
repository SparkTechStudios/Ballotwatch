// Value: protects=the count of real people and new accounts, and what a page address may give away;
//   fails_when=a script-made event counts as a person, a returning reader counts as a new account, or a sign-in code, a search or an email address leaves the site;
//   why_new=nothing told people from machines, and Vercel's script sends whole addresses; seam=window events + the analytics call
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import { countRealVisit, countSignIn, countSignUp } from '../../src/utils/measure'

beforeEach(() => { track.mockReset(); localStorage.clear() })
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
  const site = 'https://www.ballotwatch.io'
  // A fresh start of the site at an address, coming from another site.
  const arrive = async (path, referrer = '') => {
    vi.resetModules()
    window.history.replaceState(null, '', path)
    Object.defineProperty(document, 'referrer', { configurable: true, value: referrer })
    const { trimAddress } = await import('../../src/utils/measure')
    return (type, to, name) => trimAddress({ type, url: site + to, payload: { name } })?.url.slice(site.length)
  }
  afterEach(() => { window.history.replaceState(null, '', '/'); delete document.referrer })

  it.each([
    ['/auth/callback?code=SECRET&next=%2Fmy-representative%3Fkept%3Dkey#access_token=x', '/auth/callback'],
    ['/auth?next=%2Fmy-representative%3Fkept%3Dkey', '/auth'],
    ['/bill/119/hr/1?utm_source=tiktok&zip=05401&ref=news&utm_foo=x', '/bill/119/hr/1?ref=news&utm_source=tiktok'],
    ['/this-week?ref=05401&utm_source=me%40example.org&utm_campaign=1+Main+St&utm_content=Jane+Doe&utm_term=who+is+my+senator', '/this-week'],
    ['/politician/V000081-nydia-velazquez/record', '/politician/V000081-nydia-velazquez/record'],
    ['/this-week?ref=ZIP-05401&utm_source=chatgpt.com&utm_campaign=jan-3', '/this-week?utm_source=chatgpt.com&utm_campaign=jan-3'],
    ['/blog/jane%40example.org', '/blog/[slug]'],
    ['/blog/05401', '/blog/[slug]'],
    ['/blog/123-Main-St', '/blog/[slug]'],
    ['/blog/Jane_Doe', '/blog/[slug]'],
    ['/politician/jane-doe', '/politician/[bioguideId]'],
    ['/bill/119/hr/1%20Main%20St', '/bill/[congress]/[billType]/[number]'],
  ])('%s', async (from, to) => {
    const sent = await arrive('/')
    expect(sent('event', from)).toBe(to)
  })

  // The letter tool looks up a reader's members on the page of a bill, a vote or a member.
  it.each([
    ['/bill/119/hr/1?utm_source=news', '/bill/[congress]/[billType]/[number]?utm_source=news'],
    ['/vote/119/senate/2/340', '/vote/[congress]/[chamber]/[session]/[roll]'],
    ['/politician/V000081-nydia-velazquez', '/politician/[bioguideId]'],
    ['/find-my-representative', '/find-my-representative'],
  ])('says only on what kind of page a lookup was made: %s', async (from, kind) => {
    const sent = await arrive('/')
    for (const name of ['lookup_first', 'lookup_returned', 'lookup_again', 'lookup_no_match', 'lookup_error']) expect(sent('event', from, name)).toBe(kind)
    expect(sent('event', from, 'real_visit')).toBe(from)
    expect(sent('pageview', from)).toBe(from)
  })

  it('gives the first page counted the labels the visit arrived with, and no other', async () => {
    const sent = await arrive('/all?ref=mail&utm_source=news&code=SECRET')
    expect(sent('event', '/auth?next=%2Fall')).toBe('/auth')
    expect(sent('pageview', '/auth?next=%2Fall')).toBe('/auth?ref=mail&utm_source=news')
    expect(sent('pageview', '/privacy')).toBe('/privacy')
  })

  it.each([
    ['https://search.example.com/find?q=who+is+my+senator', 'https://search.example.com/'],
    ['android-app://com.google.android.gm/', 'android-app://com.google.android.gm/'],
    ['', ''],
  ])('keeps only the site a visit came from: %s', async (referrer, kept) => {
    const sent = await arrive('/', referrer)
    expect(document.referrer).toBe(kept)
    expect(sent('pageview', '/privacy')).toBe('/privacy')
  })

  it('counts nothing, and breaks nothing, when the browser does not let the page shorten that site', async () => {
    vi.resetModules()
    vi.stubGlobal('document', Object.freeze({ referrer: 'https://search.example.com/find?q=who+is+my+senator' }))
    const { trimAddress } = await import('../../src/utils/measure')
    expect(trimAddress({ type: 'pageview', url: `${site}/privacy` })).toBeNull()
    vi.unstubAllGlobals()
  })
})

describe('new accounts and sign-ins', () => {
  const at = (minutes) => new Date(Date.UTC(2026, 11, 25, 12) + minutes * 60000).toISOString()

  it('counts a new email account when it is created, and never an address that already had one', () => {
    const fresh = { identities: [{}], created_at: at(0), confirmation_sent_at: at(0.1) }
    countSignUp(fresh)
    countSignUp({ identities: [{}], created_at: at(0), last_sign_in_at: at(0) }) // no confirmation needed
    countSignUp(fresh, '/my-representative?kept=mine') // to save what a lookup found
    expect(track.mock.calls).toEqual(['other', 'other', 'lookup'].map((from) => ['signed_up', { method: 'email', from }]))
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
    ['with Google, on a clock that went backwards', { provider_token: 't', user: { created_at: at(0), last_sign_in_at: at(-1) } }, 'signed_in', 'google'],
    ['with a password, right after confirming', { user: { created_at: at(0), confirmed_at: at(10), last_sign_in_at: at(11) } }, 'signed_in', 'email'],
  ])('counts a sign-in %s', (_, session, name, method) => {
    countSignIn(session)
    expect(track.mock.calls).toEqual([[name, name === 'signed_up' ? { method, from: 'other' } : { method }]])
  })

  it('counts a new Google account once, also when it signs in again within a minute', () => {
    const again = (minutes) => countSignIn({ provider_token: 't', user: { created_at: at(3), last_sign_in_at: at(3 + minutes) } })
    again(0.02)
    sessionStorage.clear() // another tab
    again(0.6)
    expect(track.mock.calls.map(([name]) => name)).toEqual(['signed_up', 'signed_in'])
  })

  it('counts nothing without a session', () => {
    countSignIn(null)
    expect(track).not.toHaveBeenCalled()
  })
})
