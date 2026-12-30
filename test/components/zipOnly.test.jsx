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
const paste = async (text) => fireEvent.paste(await field(), { clipboardData: { getData: () => text } })
const drop = async (text) => fireEvent.drop(await field(), { dataTransfer: { getData: () => text } })

describe.each(Object.entries(FIELDS))('what is pasted or dropped into the ZIP field of %s', (_, show) => {
  beforeEach(show)

  it.each([
    ['97201', '97201'],
    [' 00901-1234\n', '00901'],
    ['972011234', '97201'],
    ['96910 Main St, Portland, OR 97201', ''], // Guam has the ZIP code 96910
    ['PO Box 96910', ''],
    ['969101', ''],
    ['969', ''],
  ])('%j gives "%s", never the beginning of something else', async (text, zip) => {
    for (const put of [paste, drop]) {
      await paste('05401')
      // False: the field took the text itself, so the browser puts nothing in.
      expect(await put(text)).toBe(false)
      expect((await field()).value).toBe(zip)
    }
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
