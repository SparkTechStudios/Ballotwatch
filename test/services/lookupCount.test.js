// Value: protects=BallotWatch's main number, people who come back in a later week to look up who represents them;
//   fails_when=a return is counted twice in a week (also in two tabs, or without storage), a second lookup hides a return, or an event carries more than fixed labels;
//   why_new=lookups were counted only for people in the opt-in study; seam=localStorage + the analytics call and the collector page
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { track, collect } = vi.hoisted(() => ({ track: vi.fn(), collect: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))
vi.mock('../../src/services/lookupPilotTelemetry', () => ({ sendLookupPilotEvent: collect }))

import { countLookup, countLookupError } from '../../src/services/lookupCount'

const names = () => track.mock.calls.map(([name]) => name)
const on = (iso) => vi.setSystemTime(new Date(iso))
const look = async (...lookup) => { countLookup(...lookup); await vi.advanceTimersByTimeAsync(0) }

beforeEach(() => { vi.useFakeTimers(); track.mockReset(); collect.mockReset(); localStorage.clear() })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('counting lookups', () => {
  it('counts one return per later week, with weeks that start on Monday, UTC', async () => {
    on('2026-12-25T15:00:00Z'); await look('zip', 'senate') // Friday
    on('2026-12-27T23:59:00Z'); await look('address', 'house') // Sunday, same week
    on('2026-12-28T00:01:00Z'); await look('saved', 'house') // Monday
    on('2026-12-29T15:00:00Z'); await look('saved', 'house')
    on('2027-01-20T15:00:00Z'); await look('zip', 'delegate') // weeks later
    expect(names()).toEqual(['lookup_first', 'lookup_again', 'lookup_returned', 'lookup_again', 'lookup_returned'])
    expect(track.mock.calls[0]).toEqual(['lookup_first', { by: 'zip', found: 'senate' }])
  })

  it('sends rep_lookup once a week, with whether and how many weeks ago there was an earlier one', async () => {
    on('2026-12-25T15:00:00Z'); await look('zip', 'senate')
    on('2026-12-27T23:59:00Z'); await look('address', 'house') // same week
    on('2026-12-28T00:01:00Z'); await look('saved', 'house')
    on('2027-01-20T15:00:00Z'); await look('zip', 'delegate')
    expect(collect.mock.calls).toEqual([
      ['rep_lookup', { returning: false, weeks: 0 }],
      ['rep_lookup', { returning: true, weeks: 1 }],
      ['rep_lookup', { returning: true, weeks: 4 }],
    ])
    expect({ ...localStorage }).toEqual({ 'bw-lookup-week': '54', 'bw-first-lookup-week': '50' })
  })

  it('counts the weeks from the last lookup where a browser kept only that one', async () => {
    localStorage.setItem('bw-lookup-week', '48')
    on('2026-12-25T15:00:00Z'); await look('zip', 'senate')
    expect(collect.mock.calls).toEqual([['rep_lookup', { returning: true, weeks: 2 }]])
  })

  it('does not count a failed lookup as one', async () => {
    on('2026-12-25T15:00:00Z')
    await look('zip', null)
    countLookupError('address')
    await look('zip', 'senate')
    expect(track.mock.calls).toEqual([
      ['lookup_no_match', { by: 'zip' }], ['lookup_error', { by: 'address' }], ['lookup_first', { by: 'zip', found: 'senate' }],
    ])
    expect(collect).toHaveBeenCalledTimes(1)
  })

  it('never counts a return, or a first lookup, that this browser cannot remember', async () => {
    localStorage.setItem('bw-lookup-week', '40')
    on('2026-12-25T15:00:00Z')
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    await look('zip', 'senate')
    await look('zip', 'senate')
    full.mockRestore()
    await look('zip', 'senate')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    await look('zip', 'senate')
    expect(names()).toEqual(['lookup_again', 'lookup_again', 'lookup_returned', 'lookup_again'])
    expect(collect).toHaveBeenCalledTimes(1)
  })

  it('lets one tab finish counting before the next one starts', async () => {
    localStorage.setItem('bw-lookup-week', '40')
    on('2026-12-25T15:00:00Z')
    const waiting = []
    vi.stubGlobal('navigator', { locks: { request: async (_, run) => { waiting.push(run) } } })
    await look('zip', 'senate'); await look('address', 'house')
    expect(track).not.toHaveBeenCalled()
    waiting.forEach((run) => run())
    expect(names()).toEqual(['lookup_returned', 'lookup_again'])
  })

  it.each([
    ['rejects', () => Promise.reject(new Error('refused'))],
    ['throws', () => { throw new Error('refused') }],
  ])('still counts, once, when the browser %s the wait', async (_, request) => {
    vi.stubGlobal('navigator', { locks: { request } })
    await look('zip', 'senate')
    expect(names()).toEqual(['lookup_first'])
  })

  it('never breaks the page when analytics fails', async () => {
    track.mockImplementation(() => { throw new Error('no analytics') })
    await expect(look('zip', 'senate')).resolves.toBeUndefined()
  })
})
