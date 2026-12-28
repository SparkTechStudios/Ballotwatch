// Value: protects=whose money the comparison shows; fails_when=a name that several members have is taken for one of them, or for a stranger; why_new=a search
//   for Mike Johnson showed Andrew Johnson of New York (reviews of December 27, 2026); seam=supabase
import { expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ asked: [], rows: [], error: null, fails: false }))
vi.mock('../../src/lib/supabase', () => ({ supabase: { from: () => { const chain = { select: () => chain, ilike: (_c, pattern) => { db.asked.push(pattern); return chain }, limit: async () => { if (db.fails) throw new Error('down'); return { data: db.error ? null : db.rows, error: db.error } } }; return chain } } }))
import { typedMember } from '../../src/services/typedMember'

it('is the one member who is called that, or says why it is nobody', async () => {
  db.rows = [{ id: 'J000299', name: 'Mike Johnson', state: 'Louisiana' }, { id: 'J000288', name: 'Henry C. Johnson', state: 'GA' }, { id: 'J000293', name: 'Johnson, Ron', state: 'WI' }]
  expect(await typedMember('Mike Johnson')).toEqual({ name: 'Mike Johnson', state: 'LA' })
  expect(await typedMember('Johnson, Ron')).toEqual({ name: 'Ron Johnson', state: 'WI' })
  expect(await typedMember('Johnson')).toEqual({ isSeveral: true })
  // Somebody who is not in Congress, by a full name, can still be looked for.
  expect(await typedMember('Lyndon Johnson')).toEqual({ isSeveral: false })
  expect(await typedMember('  %  ')).toEqual({ isSeveral: true })
  expect(db.asked).toEqual(['%johnson%', '%johnson%', '%johnson%', '%johnson%'])
  db.rows = [{ id: 'S000033', name: 'Bernard Sanders', state: 'VT' }]
  expect(await typedMember('Sanders')).toEqual({ name: 'Bernard Sanders', state: 'VT' })
  db.rows = []
  expect(await typedMember('Smith')).toEqual({ isSeveral: true })
  db.error = { message: 'down' }
  expect(await typedMember('Mike Johnson')).toEqual({ isUnread: true })
  db.fails = true
  expect(await typedMember('Mike Johnson')).toEqual({ isUnread: true })
})
