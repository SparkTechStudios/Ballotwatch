import { afterEach, describe, it, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { HelmetProvider } from 'react-helmet-async'
import DonationComparison from '../../src/components/DonationComparison'

vi.mock('../../src/services/typedMember', () => ({ typedMember: async (typed) => ({ McConnell: { name: 'Mitch McConnell', state: 'KY' }, Johnson: { isSeveral: true }, 'Mike Johnson': { isUnread: true }, 'Jamie Jordan': { isSeveral: true, member: 'Jim Jordan' } })[typed] ?? { isSeveral: false } }))
vi.mock('../../src/services/donations', () => ({
  getDonationsByPoliticianName: vi.fn(),
  formatCurrency: (amount) => `$${Math.round(amount).toLocaleString()}`,
  getMoneyVotesCorrelation: vi.fn().mockResolvedValue([]),
}))

import { getDonationsByPoliticianName } from '../../src/services/donations'

afterEach(cleanup)

function renderComparison() {
  return render(
    <HelmetProvider>
      <MemoryRouter>
        <DonationComparison />
      </MemoryRouter>
    </HelmetProvider>
  )
}

// Value: protects=an unanswered question is no zero; fails_when=a side that could not be read has "None" in every row, or an amount is without its
//   member for a screen reader; why_new=both were so until December 27, 2026; seam=the mocked service
it('says "No data" for a side that could not be read, and whose each amount is', async () => {
  getDonationsByPoliticianName
    .mockResolvedValueOnce({ candidate: { name: 'PELOSI, NANCY', office: 'House', state: 'CA', district: '11' }, totalRaised: null, cycle: 2026, donors: [{ name: 'DONOR A', employer: 'GOOGLE', totalAmount: 5000, entityType: 'IND' }, { name: 'FORD, JOHN', employer: '', totalAmount: 2000, entityType: 'IND' }] })
    .mockResolvedValueOnce(null)
  const { container } = renderComparison()
  fireEvent.change(screen.getByPlaceholderText('e.g., Nancy Pelosi'), { target: { value: 'Nancy Pelosi' } })
  fireEvent.change(screen.getByPlaceholderText('e.g., Mitch McConnell'), { target: { value: 'Somebody Else' } })
  fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
  await screen.findByText('PELOSI, NANCY')
  // Whoever named no employer has no row, whatever their own name sounds like.
  expect([...container.querySelectorAll('.comparison-row')].map((row) => [...row.querySelectorAll('.comparison-col-label, .comparison-amount')].map((each) => each.textContent)))
    .toEqual([['Technology', 'PELOSI, NANCY: $5K, 71%', 'Somebody Else: No data']])
  expect(screen.getByText(/2 donors for the first member, no data for the second\. Each share is of what those donors gave together\. The industry is our own estimate, from the employer and the occupation that a person reported and from the name of a committee\./)).toBeInTheDocument()
  // Two people can have one name, and a missing total still has its election.
  expect([...container.querySelectorAll('.comparison-header-row .comparison-col')[0].children].map((each) => each.textContent)).toEqual(['PELOSI, NANCY', 'House, California, District 11', 'Total not available', 'for the 2026 election cycle'])
})

// Value: protects=nobody else's money under a member's name; fails_when=a last name alone, or a list that could not be read, still shows somebody;
//   why_new="Johnson" showed Andrew Johnson of New York; seam=the mocked services
it('asks for a fuller name instead of showing somebody', async () => {
  getDonationsByPoliticianName.mockReset()
  renderComparison()
  const compare = (first, second) => {
    fireEvent.change(screen.getByPlaceholderText('e.g., Nancy Pelosi'), { target: { value: first } })
    fireEvent.change(screen.getByPlaceholderText('e.g., Mitch McConnell'), { target: { value: second } })
    fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
  }
  compare('Johnson', 'McConnell')
  expect(await screen.findByText('“Johnson” can be more than one person. Type a first and a last name.')).toBeInTheDocument()
  compare('McConnell', 'Mike Johnson')
  expect(await screen.findByText('We could not look up who that is just now. Try again in a moment.')).toBeInTheDocument()
  compare('Jamie Jordan', 'McConnell')
  expect(await screen.findByText('“Jamie Jordan” can be more than one person. Type “Jim Jordan” for the member of Congress. For somebody else, add the middle name.')).toBeInTheDocument()
  expect(getDonationsByPoliticianName).not.toHaveBeenCalled()
})

describe('DonationComparison', () => {
  it('renders input fields and compare button', () => {
    renderComparison()
    expect(screen.getByPlaceholderText('e.g., Nancy Pelosi')).toBeInTheDocument()
    expect(screen.getByPlaceholderText('e.g., Mitch McConnell')).toBeInTheDocument()
    expect(screen.getByText('Compare')).toBeInTheDocument()
  })

  it('disables compare button when inputs are empty', () => {
    renderComparison()
    const buttons = screen.getAllByRole('button', { name: 'Compare' })
    expect(buttons[0].disabled).toBe(true)
  })

  it('shows results after comparison', async () => {
    getDonationsByPoliticianName
      .mockResolvedValueOnce({
        candidate: { name: 'PELOSI, NANCY', id: 'H8CA05035' },
        totalRaised: 5000000,
        donors: [
          { name: 'DONOR A', employer: 'GOOGLE', totalAmount: 5000, occupation: 'engineer' },
        ],
      })
      .mockResolvedValueOnce({
        candidate: { name: 'MCCONNELL, MITCH', id: 'S2KY00012' },
        totalRaised: 8000000,
        donors: [
          { name: 'DONOR B', employer: 'EXXON MOBIL', totalAmount: 3000, occupation: 'executive' },
        ],
      })

    renderComparison()

    const inputsA = screen.getAllByPlaceholderText('e.g., Nancy Pelosi')
    const inputsB = screen.getAllByPlaceholderText('e.g., Mitch McConnell')
    fireEvent.change(inputsA[0], { target: { value: 'Nancy Pelosi' } })
    fireEvent.change(inputsB[0], { target: { value: 'McConnell' } })
    const buttons = screen.getAllByText('Compare')
    fireEvent.click(buttons[0])

    const name = await screen.findByText('PELOSI, NANCY')
    expect(name).toBeInTheDocument()
    expect(screen.getByText('MCCONNELL, MITCH')).toBeInTheDocument()
    expect(screen.getByText(/largest contributions, up to 100 from people and organizations and up to 100 from other political committees: 1 donor for the first member, 1 donor for the second/)).toBeInTheDocument()
    // Under the name on record, and in the state, of the one member who is called that.
    expect(getDonationsByPoliticianName.mock.calls.slice(-2)).toEqual([['Nancy Pelosi', ''], ['Mitch McConnell', 'KY']])
  })
})
