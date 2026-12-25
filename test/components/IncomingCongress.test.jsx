import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import IncomingCongress, { IncomingProfile } from '../../src/components/IncomingCongress'

const at = (path) => render(
  <HelmetProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/incoming-congress" element={<IncomingCongress />} />
    <Route path="/incoming-congress/:slug" element={<IncomingProfile />} />
  </Routes></MemoryRouter></HelmetProvider>)

describe('the page on the new Congress', () => {
  afterEach(cleanup)

  it('lists both new members from Louisiana and dates the snapshot', () => {
    at('/incoming-congress')
    expect(screen.getByRole('link', { name: 'Gabe Firment' })).toHaveAttribute('href', '/incoming-congress/gabe-firment')
    expect(screen.getByRole('link', { name: 'Blake Miguez' })).toBeInTheDocument()
    expect(screen.getByText(/as of December 17, 2026\./)).toBeInTheDocument()
  })

  it.each([
    ['sherrod-brown', 'Succeeded Jon Husted.'],
    ['annie-andrews', 'Elected to succeed Darline Graham.'],
  ])('says on the profile of %s whether the seat has changed hands', (slug, line) => {
    at(`/incoming-congress/${slug}`)
    expect(screen.getByText(line)).toBeInTheDocument()
  })

  it.each([
    ['gabe-firment', 'https://clerk.house.gov/xml/lists/unofficial-120-member-elect-data.xml'],
    ['mary-peltola', 'https://employment.senate.gov/2026-senators-elect-resume-collection/'],
  ])('links the profile of %s to its own chamber\'s list', (slug, href) => {
    at(`/incoming-congress/${slug}`)
    expect(screen.getByRole('link', { name: 'Election source' })).toHaveAttribute('href', href)
  })
})
