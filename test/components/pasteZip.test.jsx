import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import RepresentativeAddressForm from '../../src/components/RepresentativeAddressForm'
import TellYourRep from '../../src/components/TellYourRep'
import ZipField from '../../src/components/ZipField'
import ZipLookup from '../../src/components/ZipLookup'

function AddressForm() {
  const [form, setForm] = useState({ street: '', city: '', state: '', zip: '' })
  return <RepresentativeAddressForm formData={form} onChange={({ target }) => setForm((f) => ({ ...f, [target.name]: target.value }))} onSubmit={() => {}} />
}
const FIELDS = {
  'the landing page': () => render(<MemoryRouter><ZipField /></MemoryRouter>),
  'the lookup page': () => render(<ZipLookup onZip={() => {}} onAddress={() => {}} />),
  'the address form': () => render(<AddressForm />),
  'the letter tool': () => {
    render(<TellYourRep context={{ kind: 'bill', ref: 'bill:119-hr-1', label: 'H.R. 1', title: 'A bill', href: '/bill/119/hr/1' }} />)
    fireEvent.click(screen.getByRole('button', { name: /Write to your representative/ }))
  },
}
beforeEach(() => localStorage.clear())
afterEach(cleanup)
const field = () => screen.findByLabelText('ZIP code')
// False when the field takes the text itself, not the browser.
const paste = async (text) => fireEvent.paste(await field(), { clipboardData: { getData: () => text } })

describe.each(Object.entries(FIELDS))('what is pasted into the ZIP field of %s', (_, show) => {
  beforeEach(show)

  it.each([
    [' 00901-1234\n', '00901'],
    ['96910 Main St, Portland, OR 97201', ''], // Guam has the ZIP code 96910
    ['PO Box 96910', ''],
  ])('%j gives "%s", never a house number or a box', async (text, zip) => {
    expect(await paste(text)).toBe(false)
    expect((await field()).value).toBe(zip)
  })

  it('digits go in as always', async () => {
    expect(await paste('97201')).toBe(true)
  })
})

it.each(['the landing page', 'the lookup page'])('%s asks for a ZIP code when something else was pasted, and stops asking for a good one', async (page) => {
  FIELDS[page]()
  await paste('PO Box 96910')
  expect(screen.getByText('Enter a five-digit ZIP code.')).toBeTruthy()
  expect((await field()).getAttribute('aria-invalid')).toBe('true')
  await paste('00901-1234')
  expect(screen.queryByText('Enter a five-digit ZIP code.')).toBeNull()
  expect((await field()).getAttribute('aria-invalid')).toBe('false')
})
