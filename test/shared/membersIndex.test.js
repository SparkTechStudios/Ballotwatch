import { describe, it, expect } from 'vitest'
import { shapeMembers, groupMembers, memberSeat } from '../../shared/membersIndex.js'

const now = new Date('2026-12-25T15:00:00Z')
const pol = (id, name, chamber, state, district, party = 'Democratic') => ({ id, name, chamber, state, district, party })

describe('shared/membersIndex', () => {
  const politicians = [
    pol('S000148', 'Charles Schumer', 'senate', 'NY', null),
    pol('P000197', 'Nancy Pelosi', 'house', 'CA', null),
    pol('N000147', 'Eleanor Holmes Norton', 'house', 'DC', '0'),
    pol('Z000001', 'Never Voted', 'house', 'TX', '3'),
    pol('X000001', 'Old Member', 'house', 'TX', '2', 'Republican'),
  ]
  const votedIds = new Set(['S000148', 'P000197', 'N000147', 'X000001'])
  const term = (id, chamber, state, district, term_end = null) => ({ bioguide_id: id, congress: 119, chamber, state, district, party: 'D', term_start: '2025-01-03', term_end, source: 'congress_gov+congress_legislators' })
  const terms = [
    term('S000148', 'senate', 'NY', null),
    term('P000197', 'house', 'CA', '11'),
    term('N000147', 'house', 'DC', '0'),
    term('X000001', 'house', 'TX', '2', '2026-03-04'),
  ]

  it('keeps only members with a recorded vote and takes the district from their term', () => {
    const { members, total, note } = shapeMembers({ politicians, votedIds, terms, now })
    expect([total, note]).toEqual([4, null])
    expect(members.map((m) => m.id)).toEqual(['S000148', 'P000197', 'N000147', 'X000001'])
    expect(members.find((m) => m.id === 'P000197')).toMatchObject({ district: '11', current: true })
    expect(members.find((m) => m.id === 'N000147').district).toBeNull()   // delegate: never "district 0"
    expect(members.find((m) => m.id === 'X000001')).toMatchObject({ district: '2', current: false })
  })

  it('calls nobody former while the dates are missing or a new Congress is not in yet', () => {
    expect(shapeMembers({ politicians, votedIds, terms: [], now }).members.every((m) => m.current)).toBe(true)
    const unchecked = terms.map((t) => ({ ...t, term_end: null, source: 'congress_gov' }))
    expect(shapeMembers({ politicians, votedIds, terms: unchecked, now }).members.every((m) => m.current)).toBe(true)
    // Noon on January 3: only the member who had left before is a former one.
    const { members, note } = shapeMembers({ politicians, votedIds, terms, now: new Date('2027-01-03T17:00:00Z') })
    expect(members.filter((m) => !m.current).map((m) => m.id)).toEqual(['X000001'])
    expect(note).toBe('The 120th Congress began January 3, 2027. We are still updating who serves in it.')
  })

  it('groups senators, representatives, delegates and former members, sorted by name', () => {
    const g = groupMembers(shapeMembers({ politicians, votedIds, terms, now }).members)
    expect(g.senate.map((m) => m.name)).toEqual(['Charles Schumer'])
    expect(g.house.map((m) => m.name)).toEqual(['Nancy Pelosi'])
    expect(g.delegates.map((m) => m.name)).toEqual(['Eleanor Holmes Norton'])
    expect(g.former.map((m) => m.name)).toEqual(['Old Member'])
  })

  it('describes the seat', () => {
    expect(memberSeat({ chamber: 'senate', state: 'NY' })).toBe('Senator')
    expect(memberSeat({ chamber: 'house', state: 'CA', district: '11' })).toBe('Representative, district 11')
    expect(memberSeat({ chamber: 'house', state: 'DC', district: null })).toBe('Delegate')
    expect(memberSeat({ chamber: 'house', state: 'PR', district: null })).toBe('Resident Commissioner')
  })
})
