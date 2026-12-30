import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { GLOSSARY } from '../../shared/glossary'

const record = vi.hoisted(() => ({}))
vi.mock('../../src/services/congress', () => ({
  getBillDetails: async () => ({ title: 'Any Act', introducedDate: '2025-03-14', latestAction: record.latest, actions: { count: record.count }, summaries: [], sponsors: [] }),
  getBillText: async () => record.texts, getBillActions: async () => ({ actions: record.actions, count: record.count }), getBillCommittees: async () => [], getVoteTalliesFromActions: async () => [],
  explainBillFromOfficialSummary: async () => null, officialSummaryParagraphs: () => [], getBillCosponsors: async () => ({ cosponsors: [], complete: true }),
}))
vi.mock('../../src/services/explanations', () => ({ getPlainEnglishExplanation: async () => ({ status: 'unavailable' }) }))
vi.mock('../../src/components/BillWatchControl', () => ({ default: () => null }))
vi.mock('../../src/components/TellYourRep', () => ({ default: () => null }))
vi.mock('../../src/components/YouWrote', () => ({ YouWroteNotes: () => null }))

import BillDetail from '../../src/components/BillDetail'

beforeEach(() => {
  vi.setSystemTime(new Date('2026-12-26T17:00:00Z'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

const step = (text, actionCode) => ({ text, actionCode })
const house = step('Passed/agreed to in House: On passage Passed by the Yeas and Nays: 226 - 188 (Roll no. 35).', '8000')
const senate = step('Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.', '17000')

function open(bill, { actions, latest = actions[0], count = actions.length, text }) {
  Object.assign(record, { latest, actions, count, texts: text ? [{ type: text }] : [] })
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[`/bill/${bill}`]}><Routes><Route path="/bill/:congress/:billType/:number" element={<BillDetail />} /></Routes></MemoryRouter>
    </HelmetProvider>,
  )
}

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
  const { container } = open(`119/${bill}`, { actions, text })
  await screen.findByText(label)
  const explain = container.querySelector('.bill-status-wrap button')
  if (!term) return expect(explain).toBeNull()
  fireEvent.click(explain)
  expect(document.body.textContent).toContain(GLOSSARY[term].def)
})

it('waits for nobody when Congress.gov did not send every step', async () => {
  open('119/hr/5362', { actions: [step('Presented to President.', '28000'), senate, house], count: 9 })
  await screen.findByText('Passed House and Senate')
  cleanup()
  // H.R. 1043 is a law, and neither its steps nor its texts came.
  open('119/hr/1043', { actions: [], latest: step('By Senator Lee from Committee on Energy and Natural Resources filed written report. Report No. 119-109.'), count: 29 })
  await screen.findByText('Report filed')
})

it('waits for nobody once the Congress of the bill is over, also on a page that is open at that moment', async () => {
  open('118/hr/2', { actions: [house] })
  await screen.findByText('Passed House')
  cleanup()
  vi.setSystemTime(new Date('2027-01-03T16:59:59Z'))
  open('119/hr/26', { actions: [house] })
  await screen.findByText('Passed House · awaiting Senate')
  vi.setSystemTime(new Date('2027-01-03T17:00:05Z'))
  act(() => { document.dispatchEvent(new Event('visibilitychange')) })
  expect(screen.getByText('Passed House')).toBeInTheDocument()
})
