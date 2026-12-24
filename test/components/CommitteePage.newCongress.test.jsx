import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const survival = vi.hoisted(() => vi.fn())
vi.mock('../../src/services/billsDb', () => ({
  getBillsForCommittee: async () => [],
  getAllBillsForCommittee: async () => [],
  getCommitteeSurvival: survival,
}))

import CommitteePage from '../../src/components/CommitteePage'

const open = () => render(
  <HelmetProvider>
    <MemoryRouter initialEntries={['/committee/HSAG']}>
      <Routes><Route path="/committee/:code" element={<CommitteePage />} /></Routes>
    </MemoryRouter>
  </HelmetProvider>,
)

beforeEach(() => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}')))
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

it('moves on to the new Congress, and does not call missing numbers zero', async () => {
  vi.setSystemTime(new Date('2027-01-04T12:00:00Z'))
  survival.mockImplementation(async (_code, c) => (c === 120 ? null : { bills_referred_as_primary: c, survival_pct: 9 }))
  open()
  expect(await screen.findByText('119 bills referred · 9% advanced')).toBeInTheDocument()
  expect(survival.mock.calls.map(([, c]) => c)).toEqual([118, 119, 120])
  expect(screen.getByText('120th:')).toBeInTheDocument()
  expect(screen.queryByText(/bills sent here/)).not.toBeInTheDocument()
})

it('shows the current Congress as before', async () => {
  vi.setSystemTime(new Date('2026-12-24T12:00:00Z'))
  survival.mockImplementation(async (_code, c) => ({ bills_referred_as_primary: c, survival_pct: 9 }))
  open()
  expect(await screen.findByText(/119 bills sent here/)).toBeInTheDocument()
  expect(survival.mock.calls.slice(-3).map(([, c]) => c)).toEqual([117, 118, 119])
})
