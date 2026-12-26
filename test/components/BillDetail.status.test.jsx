import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { GLOSSARY } from '../../shared/glossary'

const record = vi.hoisted(() => ({ latest: {}, actions: [], texts: [] }))
vi.mock('../../src/services/congress', () => ({
  getBillDetails: async () => ({ title: 'Any Act', introducedDate: '2025-03-14', latestAction: record.latest, summaries: [], sponsors: [] }),
  getBillText: async () => record.texts, getBillActions: async () => record.actions, getBillCommittees: async () => [], getVoteTalliesFromActions: async () => [],
  explainBillFromOfficialSummary: async () => null, officialSummaryParagraphs: () => [], getBillCosponsors: async () => ({ cosponsors: [], complete: true }),
}))
vi.mock('../../src/services/explanations', () => ({ getPlainEnglishExplanation: async () => ({ status: 'unavailable' }) }))
vi.mock('../../src/components/BillWatchControl', () => ({ default: () => null }))
vi.mock('../../src/components/TellYourRep', () => ({ default: () => null }))
vi.mock('../../src/components/YouWrote', () => ({ YouWroteNotes: () => null }))

import BillDetail from '../../src/components/BillDetail'

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const step = (text, actionCode) => ({ text, actionCode })
const house = step('Passed/agreed to in House: On passage Passed by the Yeas and Nays: 226 - 188 (Roll no. 35).', '8000')
const senate = step('Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.', '17000')

// What the page says of a bill, and the explanation behind the ⓘ, has to be true of that bill. Real bills of December 2026,
// with the steps that decide, but for the last two.
it.each([
  ['hr/6644', [step('Became Public Law No: 119-101.', '36000'), senate, house], 'Became law', 'enacted'],
  ['hr/1043', [step('By Senator Lee from Committee on Energy and Natural Resources filed written report. Report No. 119-109.', '14900'), step('Became Public Law No: 119-68.', '36000')], 'Became law', 'enacted'],
  ['hr/131', [step('Vetoed by President.', '31000'), step('Presented to President.', '28000'), senate, house], 'Vetoed by the President', 'veto'],
  ['hr/5362', [step('Presented to President.', '28000'), senate, house], 'Passed House and Senate · awaiting President', 'passedBoth'],
  ['hr/26', [step('Received in the Senate and Read twice and referred to the Committee on Energy and Natural Resources.'), house], 'Passed House · awaiting Senate', 'passed'],
  ['hr/4366', [step('Rule H. Res. 988 passed House.', 'H1L220')], 'In progress', null],
  ['hr/9022', [step('Rules Committee Resolution H. Res. 1377 Reported to House. Rule provides for consideration of H.R. 1181 and H.R. 9022.', 'H1L210')], 'In progress', null],
  ['hr/3168', [step('Ordered to be Reported in the Nature of a Substitute (Amended) by Voice Vote.')], 'In committee', 'committee'],
  ['hconres/89', [step('Failed of passage in Senate by Yea-Nay Vote. 49 - 50. Record Vote Number: 244.'), house], 'Failed', null],
  ['hres/293', [step('Pursuant to the provisions of H. Res. 294, H. Res. 293 is considered passed House.')], 'Passed House', 'resolution'],
  ['hconres/9', [senate, house], 'Passed House and Senate', 'resolution', 'Enrolled Bill'],
  ['hconres/999', [house], 'Passed House · awaiting Senate', 'resolution'],
  ['s/9999', [senate], 'Passed Senate · awaiting House', 'passed'],
])('%s', async (bill, actions, label, term, text) => {
  Object.assign(record, { latest: actions[0], actions, texts: text ? [{ type: text }] : [] })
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
