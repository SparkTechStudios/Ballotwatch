import { describe, expect, it } from 'vitest'
import { isSuffix, readingName } from '../../shared/memberNames.js'

describe('a name as people read it', () => {
  it.each([
    ['Bean, Aaron', 'Aaron Bean'],
    ['Robert Aderholt', 'Robert Aderholt'],
    ['Van Drew, Jefferson', 'Jefferson Van Drew'],
    ['Velázquez, Nydia M.', 'Nydia M. Velázquez'],
    // As Congress.gov writes them, in its list and on the member's own page.
    ['King, Angus S., Jr.', 'Angus S. King Jr.'],
    ['Weber, Randy K. Sr.', 'Randy K. Weber Sr.'],
    ['Randy K. Weber, Sr.', 'Randy K. Weber Sr.'],
    ['Angus S. King Jr.', 'Angus S. King Jr.'],
    ['Smith, John, III', 'John Smith III'],
    ['Pelosi,', 'Pelosi'],
    ['', ''], [null, ''], [undefined, ''],
  ])('%s', (written, read) => expect(readingName(written)).toBe(read))

  it('knows a suffix from a name', () => {
    expect(['Jr.', 'jr', 'Sr.', 'II', 'III', 'IV'].every(isSuffix)).toBe(true)
    expect(['King', 'J.', 'V.', 'Srinivasan', ''].some(isSuffix)).toBe(false)
  })
})
