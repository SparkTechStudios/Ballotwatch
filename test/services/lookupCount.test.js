// Value: protects=BallotWatch's main number, people who come back in a later week to look up who represents them;
//   fails_when=a return is counted twice in a week (also in two tabs, or without storage), a second lookup hides a return, or an event carries more than fixed labels;
//   why_new=lookups were counted only for people in the opt-in study; seam=localStorage + the analytics call
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import { countLookup, countLookupError } from '../../src/services/lookupCount'

const names = () => track.mock.calls.map(([name]) => name)
const on = (iso) => vi.setSystemTime(new Date(iso))

beforeEach(() => { vi.useFakeTimers(); track.mockReset(); localStorage.clear() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('counting lookups', () => {
  it('counts one return per later week, with weeks that start on Monday in Washington', () => {
    on('2026-12-25T15:00:00Z'); countLookup('zip', 'senate') // Friday
    on('2026-12-27T23:00:00Z'); countLookup('address', 'house') // Sunday, same week
    on('2026-12-28T04:30:00Z'); countLookup('address', 'house') // still Sunday evening in Washington
    on('2026-12-28T15:00:00Z'); countLookup('saved', 'house') // Monday
    on('2026-12-29T15:00:00Z'); countLookup('saved', 'house')
    on('2027-01-20T15:00:00Z'); countLookup('zip', 'delegate') // weeks later
    expect(names()).toEqual(['lookup_first', 'lookup_again', 'lookup_again', 'lookup_returned', 'lookup_again', 'lookup_returned'])
    expect(track.mock.calls[0]).toEqual(['lookup_first', { by: 'zip', found: 'senate' }])
  })

  it('does not count a failed lookup as one', () => {
    on('2026-12-25T15:00:00Z')
    countLookup('zip', null)
    countLookupError('address')
    countLookup('zip', 'senate')
    expect(track.mock.calls).toEqual([
      ['lookup_no_match', { by: 'zip' }], ['lookup_error', { by: 'address' }], ['lookup_first', { by: 'zip', found: 'senate' }],
    ])
  })

  it('never counts a return, or a first lookup, that this browser cannot remember', () => {
    localStorage.setItem('bw-lookup-week', '40')
    on('2026-12-25T15:00:00Z')
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    countLookup('zip', 'senate')
    countLookup('zip', 'senate')
    full.mockRestore()
    countLookup('zip', 'senate')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    countLookup('zip', 'senate')
    expect(names()).toEqual(['lookup_again', 'lookup_again', 'lookup_returned', 'lookup_again'])
  })

  it('lets one tab finish counting before the next one starts', async () => {
    localStorage.setItem('bw-lookup-week', '40')
    on('2026-12-25T15:00:00Z')
    const waiting = []
    vi.stubGlobal('navigator', { locks: { request: async (_, run) => { waiting.push(run) } } })
    countLookup('zip', 'senate'); countLookup('address', 'house')
    expect(track).not.toHaveBeenCalled()
    waiting.forEach((run) => run())
    expect(names()).toEqual(['lookup_returned', 'lookup_again'])
  })

  it('never breaks the page when analytics fails', () => {
    track.mockImplementation(() => { throw new Error('no analytics') })
    expect(() => countLookup('zip', 'senate')).not.toThrow()
  })
})
