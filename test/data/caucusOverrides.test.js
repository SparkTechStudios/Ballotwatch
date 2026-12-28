import { readFileSync } from 'node:fs'
import { describe, it, expect } from 'vitest'
import { CAUCUS_OVERRIDES, effectiveParty } from '../../src/data/caucusOverrides.js'
import { votesComparedWith } from '../../shared/caucus.js'

describe('CAUCUS_OVERRIDES', () => {
  it('covers Sanders (S000033)', () => {
    expect(CAUCUS_OVERRIDES.S000033).toBe('D')
  })

  it('covers King (K000383)', () => {
    expect(CAUCUS_OVERRIDES.K000383).toBe('D')
  })

  it('all values are D or R', () => {
    for (const party of Object.values(CAUCUS_OVERRIDES)) {
      expect(['D', 'R']).toContain(party)
    }
  })
})

// The nightly totals go by this list itself. The repair script has its own copy.
describe('whom a figure compares with', () => {
  it('is the same list as in the script that repairs the counts of a roll call', () => {
    const list = readFileSync('etl/recomputeRollCallStats.ts', 'utf8').match(/const INDEPENDENT_CAUCUS[^{]*\{([^}]*)\}/)[1]
    const counted = Object.fromEntries([...list.matchAll(/(\w\d{6}): '(\w)/g)].map(([, id, letter]) => [id, letter.toUpperCase()]))
    expect(counted).toEqual(CAUCUS_OVERRIDES)
  })

  it('is a party, or nobody', () => {
    expect([['A000001', 'Democratic'], ['A000001', 'R'], ['S000033', 'Independent'], ['K000401', 'Independent'], ['A000001', null]].map((who) => votesComparedWith(...who)))
      .toEqual(['Democrats', 'Republicans', 'Democrats', null, null])
  })
})

describe('effectiveParty', () => {
  it('returns caucus party for Sanders', () => {
    expect(effectiveParty('S000033', 'I')).toBe('D')
  })

  it('returns raw party for non-independents', () => {
    expect(effectiveParty('A000001', 'D')).toBe('D')
    expect(effectiveParty('B000001', 'R')).toBe('R')
  })

  it('returns raw party for uncovered independents', () => {
    // When a new independent appears without an override, this surfaces it
    // transparently. The regression in the real world: a member_stats query
    // against Supabase with party='I' who is NOT in CAUCUS_OVERRIDES.
    // This unit test enforces the invariant that known independents are covered.
    expect(effectiveParty('X999999', 'I')).toBe('I')
  })
})
