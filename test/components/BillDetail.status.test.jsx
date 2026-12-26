import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { GLOSSARY } from '../../shared/glossary'

const latest = vi.hoisted(() => ({ text: '' }))
vi.mock('../../src/services/congress', () => ({
  getBillDetails: async () => ({ title: 'Any Act', introducedDate: '2025-03-14', latestAction: latest, summaries: [], sponsors: [] }),
  getBillText: async () => [], getBillActions: async () => [], getBillCommittees: async () => [], getVoteTalliesFromActions: async () => [],
  explainBillFromOfficialSummary: async () => null, officialSummaryParagraphs: () => [], getBillCosponsors: async () => ({ cosponsors: [], complete: true }),
}))
vi.mock('../../src/services/explanations', () => ({ getPlainEnglishExplanation: async () => ({ status: 'unavailable' }) }))
vi.mock('../../src/components/BillWatchControl', () => ({ default: () => null }))
vi.mock('../../src/components/TellYourRep', () => ({ default: () => null }))
vi.mock('../../src/components/YouWrote', () => ({ YouWroteNotes: () => null }))

import BillDetail from '../../src/components/BillDetail'

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

// What the page says of a bill, and the explanation behind the ⓘ, has to be true of that bill. The first seven are real
// last actions of December 2026, the last two are made up.
it.each([
  ['hr/6644', 'Became Public Law No: 119-101.', 'Became law', 'enacted'],
  ['hr/3377', 'Became Private Law No: 119-1.', 'Became law', 'enacted'],
  ['hr/5362', 'Presented to President.', 'Passed House and Senate · awaiting President', 'passedBoth'],
  ['hr/4366', 'Rule H. Res. 988 passed House.', 'In progress', null],
  ['hr/9022', 'Rules Committee Resolution H. Res. 1377 Reported to House. Rule provides for consideration of H.R. 1181 and H.R. 9022.', 'In progress', null],
  ['hr/3168', 'Ordered to be Reported in the Nature of a Substitute (Amended) by Voice Vote.', 'In committee', 'committee'],
  ['hres/293', 'Pursuant to the provisions of H. Res. 294, H. Res. 293 is considered passed House.', 'Passed House', 'resolution'],
  ['hconres/999', 'Passed House.', 'Passed House · awaiting Senate', 'resolution'],
  ['s/9999', 'Passed Senate without amendment by Unanimous Consent.', 'Passed Senate · awaiting House', 'passed'],
])('%s, "%s"', async (bill, text, label, term) => {
  latest.text = text
  const { container } = render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[`/bill/119/${bill}`]}><Routes><Route path="/bill/:congress/:billType/:number" element={<BillDetail />} /></Routes></MemoryRouter>
    </HelmetProvider>,
  )
  await screen.findByText(label)
  const explain = container.querySelector('.bill-status-wrap button')
  if (!term) return expect(explain).toBeNull()
  fireEvent.click(explain)
  expect(document.body.textContent).toContain(GLOSSARY[term].def)
})
