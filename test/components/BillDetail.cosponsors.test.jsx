import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// H.R. 2102 has 342 cosponsors, which is two requests. Congress.gov answers some with an error.

const { getBillCosponsors } = vi.hoisted(() => ({ getBillCosponsors: vi.fn() }))
vi.mock('../../src/services/congress', () => ({
  getBillDetails: async () => ({
    title: 'Major Richard Star Act', introducedDate: '2025-03-14', latestAction: { text: 'Referred to the Committee.' }, summaries: [], cosponsors: { count: 342 },
    sponsors: [{ bioguideId: 'B001257', fullName: 'Rep. Bilirakis, Gus M. [R-FL-12]', firstName: 'Gus', lastName: 'Bilirakis', party: 'R', state: 'FL' }],
  }),
  getBillText: async () => [], getBillActions: async () => ({ actions: [], complete: true }), getBillCommittees: async () => [], getVoteTalliesFromActions: async () => [],
  explainBillFromOfficialSummary: async () => null, officialSummaryParagraphs: () => [], getBillCosponsors,
}))
vi.mock('../../src/services/explanations', () => ({ getPlainEnglishExplanation: async () => ({ status: 'unavailable' }) }))
vi.mock('../../src/components/BillWatchControl', () => ({ default: () => null }))
vi.mock('../../src/components/TellYourRep', () => ({ default: () => null }))
vi.mock('../../src/components/YouWrote', () => ({ YouWroteNotes: () => null }))

import BillDetail from '../../src/components/BillDetail'

const members = (n) => Array.from({ length: n }, (_, i) => ({ bioguideId: `X${String(i).padStart(6, '0')}`, fullName: `Rep. Member, Number ${i} [D-TX-1]`, party: 'D', state: 'TX' }))
const open = async () => {
  const { container } = render(
    <HelmetProvider>
      <MemoryRouter initialEntries={['/bill/119/hr/2102']}><Routes><Route path="/bill/:congress/:billType/:number" element={<BillDetail />} /></Routes></MemoryRouter>
    </HelmetProvider>,
  )
  await screen.findByText('Sponsor')
  return { byline: () => container.querySelector('.bill-masthead-byline').textContent, section: () => container.querySelector('#sponsors-section')?.textContent, shown: () => container.querySelectorAll('.bill-cosp-item').length }
}

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('lists every cosponsor, and counts them by party', async () => {
  getBillCosponsors.mockResolvedValue({ cosponsors: members(342), complete: true })
  const page = await open()
  expect(page.byline()).toContain('with 342 cosponsors')
  expect(page.section()).toBe('Cosponsors (342)342 DemocratsView all 342')
  fireEvent.click(screen.getByRole('button', { name: 'View all 342' }))
  expect(page.shown()).toBe(342)
})

it('says how many there are when the list stopped half way, and does not count half of them by party', async () => {
  getBillCosponsors.mockResolvedValue({ cosponsors: members(250), complete: false })
  const page = await open()
  expect(page.byline()).toContain('with 342 cosponsors')
  expect(page.section()).toBe('Cosponsors (342)View 250 of 342')
  fireEvent.click(screen.getByRole('button', { name: 'View 250 of 342' }))
  expect(page.shown()).toBe(250)
})

it('still says how many there are when none of the list came', async () => {
  getBillCosponsors.mockResolvedValue({ cosponsors: [], complete: false })
  const page = await open()
  expect(page.byline()).toContain('with 342 cosponsors')
  expect(page.section()).toBeUndefined()
})
