import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import TellYourRep from '../../src/components/TellYourRep'
import ZipField from '../../src/components/ZipField'
import ZipLookup from '../../src/components/ZipLookup'

const FIELDS = {
  'the landing page': () => render(<MemoryRouter><ZipField /></MemoryRouter>),
  'the lookup page': () => render(<ZipLookup onZip={() => {}} onAddress={() => {}} />),
  'the letter tool': () => {
    render(<TellYourRep context={{ kind: 'bill', ref: 'bill:119-hr-1', label: 'H.R. 1', title: 'A bill', href: '/bill/119/hr/1' }} />)
    fireEvent.click(screen.getByRole('button', { name: /Write to your representative/ }))
  },
}
beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe.each(Object.entries(FIELDS))('what is pasted into the ZIP field of %s', (_, show) => {
  // False when the field takes the text itself, not the browser.
  const paste = async (text) => {
    show()
    const input = await screen.findByLabelText('ZIP code')
    return [fireEvent.paste(input, { clipboardData: { getData: () => text } }), input.value]
  }

  it.each([
    ['96910 Main St, Portland, OR 97201', '97201'], // Guam has the ZIP code 96910
    ['10001 SW 5th Ave, Portland, Oregon 97204-1912, United States', '97204'],
    [' 00901-1234\n', '00901'],
    ['96910 Main St, Portland', ''],
  ])('%j gives "%s", never the house number', async (text, zip) => {
    expect(await paste(text)).toEqual([false, zip])
  })

  it('digits go in as always', async () => {
    expect((await paste('97201'))[0]).toBe(true)
  })
})
