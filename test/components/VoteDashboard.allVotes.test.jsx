// Value: protects=a member's whole list of votes, each with its official record; fails_when=the list ends at 500, repeats or skips a vote, has no link to a
//   vote, or hides a failed read; why_new=it ended at 500 of up to 745 votes without one link until December 29, 2026; seam=the real service on a mocked client
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const db = vi.hoisted(() => ({ votes: [], calls: [], reads: 0, isDown: false, noQuestions: false }))
// Answers as the database does: filtered, in the order that is asked for, and never more than asked for.
vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    from: (table) => {
      const orders = []
      let rows = table === 'votes' ? [...db.votes] : table === 'roll_calls' ? [...db.calls] : []
      let single = false
      const query = {
        select: () => query,
        eq: (key, value) => { rows = rows.filter((row) => row[key] === undefined || row[key] === value); return query },
        in: (key, values) => { rows = rows.filter((row) => values.includes(row[key])); return query },
        lt: (key, value) => { rows = rows.filter((row) => row[key] < value); return query },
        lte: () => query,
        gt: () => query,
        order: (key, { ascending }) => { orders.push([key, ascending ? 1 : -1]); return query },
        limit: (count) => {
          rows.sort((a, b) => orders.reduce((found, [key, way]) => found || way * (a[key] > b[key] ? 1 : a[key] < b[key] ? -1 : 0), 0))
          rows = rows.slice(0, count)
          return query
        },
        maybeSingle: () => { single = true; return query },
        then: (resolve) => {
          if (table === 'votes') db.reads += 1
          resolve((table === 'votes' && db.isDown) || (table === 'roll_calls' && db.noQuestions) ? { data: null, error: { message: 'down' } } : { data: single ? null : rows, error: null })
        },
      }
      return query
    },
  },
}))
import VoteDashboard from '../../src/components/VoteDashboard'

const DAY = 24 * 60 * 60 * 1000
// Roll 1 is of January 3, 2025, and each day has seven votes. The ids are in another order than the votes.
const member = (count) => {
  db.votes = Array.from({ length: count }, (_, i) => ({
    id: (i * 7919) % 100003, politician_id: 'A000001', bill_id: i % 3 ? '119-hr-1' : null, bills: i % 3 ? { id: '119-hr-1', title: 'A Bill' } : null,
    roll_call_id: `house-119-1-${i + 1}`, voted_at: new Date(Date.UTC(2025, 0, 3) + Math.floor(i / 7) * DAY).toISOString().slice(0, 10), position: 'Yea', source_url: 'x',
  }))
  db.calls = db.votes.map(({ roll_call_id: id }) => ({ id, question: 'On Passage' }))
}
const rolls = () => [...document.querySelectorAll('.dash-card-date a[href^="/vote/"]')].map((link) => Number(link.getAttribute('href').split('/').at(-1)))
const down = (count) => Array.from({ length: count }, (_, i) => count - i)
const button = () => document.querySelector('.dash-load-more')
const open = async () => {
  render(<MemoryRouter><VoteDashboard bioguideId="A000001" /></MemoryRouter>)
  await vi.waitFor(() => expect(document.querySelector('.dash-loading')).toBeNull())
}
const showAll = async (until = () => !button()) => {
  for (let i = 0; i < 60 && !until(); i++) {
    fireEvent.click(button())
    await vi.waitFor(() => expect(button()?.textContent).not.toBe('Loading older votes'))
  }
}

beforeEach(() => { Object.assign(db, { reads: 0, isDown: false, noQuestions: false }); vi.spyOn(console, 'warn').mockImplementation(() => {}) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('reaches the very first of 745 votes, each once and with its links', async () => {
  member(745)
  Object.assign(db.votes[1], { position: 'Candidate', candidate: 'Johnson (LA)', bill_id: null, bills: null })
  db.calls[1].question = 'Election of the Speaker'
  await open()
  expect(rolls()).toEqual(down(745).slice(0, 20))
  // Nobody knows yet how many are left.
  expect(button()).toHaveTextContent(/^Show more votes$/)
  expect(db.reads).toBe(1)
  await showAll()
  expect(rolls()).toEqual(down(745))
  expect(db.reads).toBe(2)
  expect(screen.getByText('All 745 recorded votes, newest first')).toBeInTheDocument()
  const cards = [...document.querySelectorAll('.dash-vote-card')]
  expect(cards.map((card) => card.querySelector('a[href^="https:"]')?.getAttribute('href'))).toEqual(down(745).map((roll) => `https://clerk.house.gov/Votes/2025${roll}`))
  // The election of the Speaker, and a vote without a bill.
  expect(cards.at(-2)).toHaveTextContent('Johnson (LA)Roll 2 · Jan 3, 2025 · Official record')
  expect(cards.at(-1)).toHaveTextContent('YesRoll 1 · Jan 3, 2025 · Official record')
}, 60000)

it.each([500, 12])('reads %i votes once, and says how many are left', async (count) => {
  member(count)
  await open()
  expect(screen.getByText(`All ${count} recorded votes, newest first`)).toBeInTheDocument()
  if (count > 20) expect(button()).toHaveTextContent(`Show more votes (${count - 20} remaining)`)
  await showAll()
  expect(rolls()).toEqual(down(count))
  expect(db.reads).toBe(1)
}, 60000)

it('says when the older votes could not be read, and reads them on another try', async () => {
  member(530)
  await open()
  db.isDown = true
  await showAll(() => screen.queryByRole('alert'))
  expect(screen.getByRole('alert')).toHaveTextContent('The older votes could not be read just now.')
  // What was there stays.
  const before = rolls()
  expect(before).toEqual(down(530).slice(0, before.length))
  expect(before.length).toBeGreaterThan(490)
  db.isDown = false
  expect(button()).toHaveTextContent(/^Try again$/)
  await showAll()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(rolls()).toEqual(down(530))
}, 60000)

// Without its question a missed vote may be one for Speaker, so it would read "Not recorded".
it('adds no older votes while their questions cannot be read, and tries again', async () => {
  member(530)
  db.votes[3].position = 'Not Voting'
  await open()
  db.noQuestions = true
  await showAll(() => screen.queryByRole('alert') || !button())
  expect(screen.getByRole('alert')).toHaveTextContent('The older votes could not be read just now.')
  expect(rolls()).not.toContain(4)
  expect(screen.queryByText(/^All 530/)).toBeNull()
  db.noQuestions = false
  expect(button()).toHaveTextContent(/^Try again$/)
  await showAll()
  expect(rolls()).toEqual(down(530))
  expect([...document.querySelectorAll('.dash-vote-card')].at(-4)).toHaveTextContent('Not voting')
}, 60000)
