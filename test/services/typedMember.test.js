// Value: protects=whose money the comparison shows; fails_when=a name that several members have is taken for one of them; why_new=a search for
//   Mike Johnson showed Andrew Johnson of New York (review of December 27, 2026); seam=supabase
import { expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({ asked: [], rows: [], fails: false }))
vi.mock('../../src/lib/supabase', () => ({ supabase: { from: () => { const chain = { select: () => chain, ilike: (_c, pattern) => { db.asked.push(pattern); return chain }, limit: async () => { if (db.fails) throw new Error('down'); return { data: db.rows } } }; return chain } } }))
import { stateOfTypedMember } from '../../src/services/typedMember'

it('is the state of the one member who is called that', async () => {
  db.rows = [{ id: 'J000299', name: 'Mike Johnson', state: 'Louisiana' }, { id: 'J000288', name: 'Henry C. Johnson', state: 'GA' }, { id: 'J000293', name: 'Ron Johnson', state: 'WI' }]
  expect(await stateOfTypedMember('Mike Johnson')).toBe('LA')
  expect(await stateOfTypedMember('Johnson, Ron')).toBe('WI')
  expect(await stateOfTypedMember('Johnson')).toBe('')
  expect(await stateOfTypedMember('Lyndon Johnson')).toBe('')
  expect(await stateOfTypedMember('  %  ')).toBe('')
  expect(db.asked).toEqual(['%johnson%', '%johnson%', '%johnson%', '%johnson%'])
  db.fails = true
  expect(await stateOfTypedMember('Mike Johnson')).toBe('')
})
