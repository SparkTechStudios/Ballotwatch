// Value: protects=whose money the comparison shows; fails_when=a name that several members have is taken for one of them, or for a stranger; why_new=a search
//   for Mike Johnson showed Andrew Johnson of New York (reviews of December 27, 2026); seam=supabase
import { beforeEach, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ rows: [], error: null, fails: false }))
vi.mock('../../src/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ limit: async () => { if (db.fails) throw new Error('down'); return { data: db.error ? null : db.rows, error: db.error } } }) }) } }))
const fec = vi.hoisted(() => ({ hasNamesake: vi.fn() }))
vi.mock('../../src/services/donations', () => fec)
import { typedMember } from '../../src/services/typedMember'

beforeEach(() => {
  fec.hasNamesake.mockReset().mockResolvedValue(false)
  Object.assign(db, { error: null, fails: false, rows: [['Mike Johnson', 'Louisiana'], ['Henry C. Johnson', 'GA'], ['Johnson, Ron', 'WI'], ['Bernard Sanders', 'VT'], ['Nydia M. Velázquez', 'NY'], ['John Rose', 'TN'], ['John Rosen', 'NV'], ['Angus S. King Jr.', 'ME'], ['Ryan Zinke', 'MT'], ['Alsobrooks, Angela D.', 'MD'], ['Debbie Wasserman Schultz', 'FL'], ['Watson Coleman, Bonnie', 'NJ'], ['Jim Jordan', 'OH'], ['James Baird', 'IN'], ['Jim Baird', 'TX']].map(([name, state]) => ({ id: name, name, state })) })
})

it.each([
  ['Mike Johnson', 'Mike Johnson', 'LA'], ['Johnson, Ron', 'Ron Johnson', 'WI'], ['Senator Ron Johnson', 'Ron Johnson', 'WI'], ['Bernie Sanders', 'Bernard Sanders', 'VT'], ['Sanders', 'Bernard Sanders', 'VT'],
  // The names of the record with their accents, however somebody types them.
  ['Nydia Velazquez', 'Nydia M. Velázquez', 'NY'], ['velázquez', 'Nydia M. Velázquez', 'NY'],
  // "Rose" also begins another name, and there is nothing to add to it.
  ['John Rose', 'John Rose', 'TN'],
  // As it is written before a short form of it.
  ['Jim Baird', 'Jim Baird', 'TX'], ['James Baird', 'James Baird', 'IN'],
  ['Bonnie Coleman', 'Bonnie Watson Coleman', 'NJ'], ['Watson Coleman', 'Bonnie Watson Coleman', 'NJ'],
  ['Ryan Zinke', 'Ryan Zinke', 'MT'], ['Angela Alsobrooks', 'Angela D. Alsobrooks', 'MD'], ['A. Alsobrooks', 'Angela D. Alsobrooks', 'MD'], ['Debbie Schultz', 'Debbie Wasserman Schultz', 'FL'], ['Wasserman Schultz, Debbie', 'Debbie Wasserman Schultz', 'FL'],
  // The record says nothing of a son or a father, and the FEC may.
  ['Bernie Sanders, Sr.', 'Bernard Sanders sr', 'VT'],
  ['Angus King', 'Angus S. King Jr.', 'ME'], ['Angus King, Jr.', 'Angus S. King Jr.', 'ME'],
])('%s is one member', async (typed, name, state) => expect(await typedMember(typed)).toEqual({ name, state }))

it('says when it can be several people, and lets a full name of somebody else through', async () => {
  for (const typed of ['Johnson', 'Rep. Johnson', 'Smith', '  %  ', '']) expect(await typedMember(typed)).toEqual({ isSeveral: true })
  for (const typed of ['Lyndon Johnson', 'John F. Kennedy', 'Angus King Sr.', 'Ryan Zink', 'Angela Angel', 'John J. Rose', 'Coleman Watson', 'Alsobrooks Angela', 'Ron Mike Johnson']) expect(await typedMember(typed)).toEqual({ isSeveral: false })
})

// The FEC has a Jamie Kaye Jordan of Texas. Jim Jordan of Ohio is the only member whom "Jamie Jordan" can mean.
it('does not take a short form of a member\'s name for them when somebody else has run under it', async () => {
  expect(await typedMember('Jamie Jordan')).toEqual({ name: 'Jim Jordan', state: 'OH' })
  expect(fec.hasNamesake.mock.calls).toEqual([['Jamie Jordan', 'OH']])
  fec.hasNamesake.mockResolvedValue(true)
  expect(await typedMember('Jamie Jordan')).toEqual({ isSeveral: true, member: 'Jim Jordan' })
  // Their own name is theirs, whoever else has it.
  expect(await typedMember('Jim Jordan')).toEqual({ name: 'Jim Jordan', state: 'OH' })
  expect(await typedMember('J. Jordan')).toEqual({ name: 'Jim Jordan', state: 'OH' })
  fec.hasNamesake.mockRejectedValue(new Error('down'))
  expect(await typedMember('Jamie Jordan')).toEqual({ isUnread: true })
})

it('says when the list could not be read', async () => {
  db.rows = []
  expect(await typedMember('Mike Johnson')).toEqual({ isUnread: true })
  db.error = { message: 'down' }
  expect(await typedMember('Mike Johnson')).toEqual({ isUnread: true })
  db.fails = true
  expect(await typedMember('Mike Johnson')).toEqual({ isUnread: true })
})
