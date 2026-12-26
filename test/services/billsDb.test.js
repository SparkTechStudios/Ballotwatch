import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Integration test for searchBillsInDb sponsor + cosponsor filters
 * (eng-review test plan). Mocks the Supabase client and asserts the
 * correct .eq() / .from()!inner join chain is built for each filter shape.
 */

const supabaseCalls = []
let answer = []

vi.mock('../../src/lib/supabase', () => {
  function makeChain(tableName) {
    const chain = {
      _table: tableName,
      _filters: {},
      select(cols) {
        chain._select = cols
        supabaseCalls.push({ op: 'select', table: tableName, cols })
        return chain
      },
      eq(col, val) {
        chain._filters[col] = val
        supabaseCalls.push({ op: 'eq', table: tableName, col, val })
        return chain
      },
      ilike(col, pattern) {
        supabaseCalls.push({ op: 'ilike', table: tableName, col, pattern })
        return chain
      },
      like(col, pattern) {
        supabaseCalls.push({ op: 'like', table: tableName, col, pattern })
        return chain
      },
      gte(col, val) {
        supabaseCalls.push({ op: 'gte', table: tableName, col, val })
        return chain
      },
      or(filter) {
        supabaseCalls.push({ op: 'or', table: tableName, filter })
        return chain
      },
      is(col, val) {
        supabaseCalls.push({ op: 'is', table: tableName, col, val })
        return chain
      },
      order() { return chain },
      limit() {
        return Promise.resolve({ data: answer, error: null })
      },
      range(from, to) {
        supabaseCalls.push({ op: 'range', table: tableName, from, to })
        return Promise.resolve({ data: [], error: null })
      },
      not() { return chain },
      maybeSingle() { return Promise.resolve({ data: null, error: null }) },
    }
    return chain
  }
  return {
    supabase: {
      from(table) {
        return makeChain(table)
      },
    },
  }
})

describe('searchBillsInDb — sponsor + cosponsor filters', () => {
  beforeEach(() => {
    supabaseCalls.length = 0
  })

  it('does not load the summaries that AI guessed from a title', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ query: 'water' })
    const { cols } = supabaseCalls.find((c) => c.op === 'select' && c.table === 'bills')
    expect(cols.split(', ')).toContain('title')
    expect(cols.split(', ')).not.toContain('summary')
  })

  it('counts who signed on and did not withdraw, except under the cosponsor filter', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    answer = [{ id: '119-hr-10', cosponsors: [{ count: 342 }] }, { id: '119-hr-1', cosponsors: [{ count: 0 }] }, { id: '119-hr-3' }]
    const found = await searchBillsInDb({ query: 'H.R. 1' })
    expect(found.map((b) => [b.id, b.cosponsors?.count, b.exact])).toEqual([['119-hr-10', 342, undefined], ['119-hr-1', 0, true], ['119-hr-3', undefined, undefined]])
    expect(supabaseCalls.find((c) => c.op === 'select').cols).toContain('cosponsors:bill_cosponsors(count)')
    expect(supabaseCalls.filter((c) => c.op === 'is')).toEqual([{ op: 'is', table: 'bills', col: 'cosponsors.withdrawn_at', val: null }])

    // PostgREST cannot tell a filter on the same table joined twice apart.
    supabaseCalls.length = 0
    await searchBillsInDb({ cosponsorBioguideId: 'W000817' })
    expect(supabaseCalls.find((c) => c.op === 'select').cols).not.toContain('(count)')
    answer = []
  })

  it('words find a title or a sponsor, whose name is stored as "Sen. Warren, Elizabeth [D-MA]"', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    const asks = async (query) => {
      supabaseCalls.length = 0
      await searchBillsInDb({ query })
      return supabaseCalls.filter((c) => ['or', 'ilike'].includes(c.op)).map((c) => c.filter ?? `${c.col}.ilike.${c.pattern}`)
    }
    expect(await asks('Elizabeth Warren')).toEqual(['title.ilike.%Elizabeth Warren%,and(sponsor_name.ilike.%Elizabeth%,sponsor_name.ilike.%Warren%)'])
    expect(await asks('Sen. Warren')).toEqual(['title.ilike.%Sen. Warren%,and(sponsor_name.ilike.%Warren%)'])
    expect(await asks('Warren, Elizabeth (D)')).toEqual(['title.ilike.%Warren  Elizabeth  D %,and(sponsor_name.ilike.%Warren%,sponsor_name.ilike.%Elizabeth%,sponsor_name.ilike.%D%)'])
    // On the way to "Representative Jackson" this must not bring every bill of the House.
    expect(await asks('rep')).toEqual(['title.ilike.%rep%'])
  })

  it('plain query → no sponsor filter, no inner join', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({})
    const sponsorEq = supabaseCalls.find((c) => c.op === 'eq' && c.col === 'sponsor_bioguide_id')
    expect(sponsorEq).toBeUndefined()
    const selectWithInner = supabaseCalls.find(
      (c) => c.op === 'select' && c.cols && c.cols.includes('bill_cosponsors!inner')
    )
    expect(selectWithInner).toBeUndefined()
  })

  it('sponsorBioguideId filter → adds .eq("sponsor_bioguide_id", X)', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ sponsorBioguideId: 'W000817' })
    const sponsorEq = supabaseCalls.find((c) => c.op === 'eq' && c.col === 'sponsor_bioguide_id')
    expect(sponsorEq).toBeDefined()
    expect(sponsorEq.val).toBe('W000817')
  })

  it('cosponsorBioguideId filter → bill_cosponsors!inner join', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ cosponsorBioguideId: 'O000172' })
    const selectWithInner = supabaseCalls.find(
      (c) => c.op === 'select' && c.cols && c.cols.includes('bill_cosponsors!inner')
    )
    expect(selectWithInner).toBeDefined()
    const cosponsorEq = supabaseCalls.find(
      (c) => c.op === 'eq' && c.col === 'bill_cosponsors.bioguide_id'
    )
    expect(cosponsorEq).toBeDefined()
    expect(cosponsorEq.val).toBe('O000172')
    // Somebody who withdrew is no cosponsor any more.
    expect(supabaseCalls.filter((c) => c.op === 'is')).toEqual([{ op: 'is', table: 'bills', col: 'bill_cosponsors.withdrawn_at', val: null }])
  })

  it('combined sponsor + cosponsor filter (intersection)', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({
      sponsorBioguideId: 'W000817',
      cosponsorBioguideId: 'O000172',
    })
    const sponsorEq = supabaseCalls.find((c) => c.op === 'eq' && c.col === 'sponsor_bioguide_id')
    const cosponsorEq = supabaseCalls.find((c) => c.op === 'eq' && c.col === 'bill_cosponsors.bioguide_id')
    expect(sponsorEq?.val).toBe('W000817')
    expect(cosponsorEq?.val).toBe('O000172')
  })

  it('REGRESSION: existing title/bill-id search works alongside sponsor filter', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({
      query: 'infrastructure',
      sponsorBioguideId: 'W000817',
    })
    const byWords = supabaseCalls.find((c) => c.op === 'or')
    expect(byWords.filter).toContain('title.ilike.%infrastructure%')
    const sponsorEq = supabaseCalls.find((c) => c.op === 'eq' && c.col === 'sponsor_bioguide_id')
    expect(sponsorEq).toBeDefined()
  })

  it('REGRESSION: bill-ID-style query still matches title.ilike + id.ilike', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ query: 'S 1234' })
    const orFilter = supabaseCalls.find((c) => c.op === 'or')
    expect(orFilter).toBeDefined()
    expect(orFilter.filter).toContain('title.ilike')
    expect(orFilter.filter).toContain('id.ilike')
  })

  it.each([['H.R. 4821', 'hr-4821'], ['h.r.4821', 'hr-4821'], ['S 4214', 's-4214'], ['H. J. Res. 5', 'hjres-5'], ['hconres-12', 'hconres-12']])('finds a bill by its number as people write it, and no other number or type: %s', async (query, id) => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ query, congress: 119 })
    expect(supabaseCalls.find((c) => c.op === 'or').filter.split(',').at(-1)).toBe(`id.ilike.%-${id}`)
  })

  it('takes other words with a number for words', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ query: 'agenda 2025', congress: 119 })
    const { filter } = supabaseCalls.find((c) => c.op === 'or')
    expect(filter).toContain('title.ilike.%agenda 2025%')
    expect(filter).not.toContain('id.ilike')
  })

  it('keeps the bill type without a Congress', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ billType: 'S', introducedFrom: '2001-01-03' })
    expect(supabaseCalls).toContainEqual(expect.objectContaining({ op: 'like', col: 'id', pattern: '%-s-%' }))
  })

  it('supports an introducedFrom floor for all-Congress archive search', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ query: 'education', introducedFrom: '2001-01-03' })
    const dateFloor = supabaseCalls.find((c) => c.op === 'gte' && c.col === 'introduced_at')
    expect(dateFloor).toBeDefined()
    expect(dateFloor.val).toBe('2001-01-03')
  })

  it('supports offset pagination for archive browsing', async () => {
    const { searchBillsInDb } = await import('../../src/services/billsDb')
    await searchBillsInDb({ congress: 107, limit: 20, offset: 40 })
    const range = supabaseCalls.find((c) => c.op === 'range')
    expect(range).toBeDefined()
    expect(range.from).toBe(40)
    expect(range.to).toBe(59)
  })
})
