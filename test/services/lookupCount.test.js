// Value: protects=BallotWatch's main number, people who come back in a later week to look up who represents them;
//   fails_when=a return is counted twice in a week (also in two tabs, or without storage), a second lookup hides a return, or an event carries more than fixed labels;
//   why_new=lookups were counted only for people in the opt-in study; seam=localStorage + the analytics call
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { track } = vi.hoisted(() => ({ track: vi.fn() }))
vi.mock('@vercel/analytics', () => ({ track }))

import { countLookup, countLookupError } from '../../src/services/lookupCount'

const names = () => track.mock.calls.map(([name]) => name)
const on = (iso) => vi.setSystemTime(new Date(iso))
const look = async (...lookup) => { countLookup(...lookup); await vi.advanceTimersByTimeAsync(0) }

beforeEach(() => { vi.useFakeTimers(); track.mockReset(); localStorage.clear() })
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

  it('says with a return how many weeks ago the first lookup was, and with nothing else', async () => {
    on('2026-12-25T15:00:00Z'); await look('zip', 'senate')
    on('2026-12-28T00:01:00Z'); await look('saved', 'house')
    on('2026-12-30T15:00:00Z'); await look('saved', 'house')
    on('2027-01-20T15:00:00Z'); await look('zip', 'delegate')
    expect(track.mock.calls).toEqual([
      ['lookup_first', { by: 'zip', found: 'senate' }],
      ['lookup_returned', { by: 'saved', found: 'house', weeks: 1 }],
      ['lookup_again', { by: 'saved', found: 'house' }],
      ['lookup_returned', { by: 'zip', found: 'delegate', weeks: 4 }],
    ])
    expect({ ...localStorage }).toEqual({ 'bw-lookup-week': '54', 'bw-first-lookup-week': '50' })
  })

  it.each([
    ['counts from the last lookup where only that week was kept', { 'bw-lookup-week': '48' }, [2, 3]],
    ['never says less than one week, also after a clock that ran ahead', { 'bw-lookup-week': '60', 'bw-first-lookup-week': '60' }, [1, 1]],
  ])('%s', async (_, kept, weeks) => {
    for (const [key, week] of Object.entries(kept)) localStorage.setItem(key, week)
    on('2026-12-25T15:00:00Z'); await look('zip', 'senate')
    on('2026-12-28T15:00:00Z'); await look('zip', 'senate')
    expect(track.mock.calls.map(([name, fields]) => [name, fields.weeks])).toEqual(weeks.map((n) => ['lookup_returned', n]))
  })

  it('still counts a return when there is no room to keep the week of the first lookup', async () => {
    localStorage.setItem('bw-lookup-week', '48')
    const { setItem } = Storage.prototype
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function keep(key, value) {
      if (key !== 'bw-lookup-week') throw new Error('full')
      setItem.call(this, key, value)
    })
    on('2026-12-25T15:00:00Z')
    await look('zip', 'senate'); await look('zip', 'senate')
    expect(track.mock.calls).toEqual([['lookup_returned', { by: 'zip', found: 'senate', weeks: 2 }], ['lookup_again', { by: 'zip', found: 'senate' }]])
  })

  it('does not count a failed lookup as one', async () => {
    on('2026-12-25T15:00:00Z')
    await look('zip', null)
    countLookupError('address')
    await look('zip', 'senate')
    expect(track.mock.calls).toEqual([
      ['lookup_no_match', { by: 'zip' }], ['lookup_error', { by: 'address' }], ['lookup_first', { by: 'zip', found: 'senate' }],
    ])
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
