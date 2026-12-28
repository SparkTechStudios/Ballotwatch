import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { makeSupabaseMock, tableOf } from '../fixtures/supabaseChain.js'
const db = makeSupabaseMock()
vi.mock('../../src/lib/supabase', () => ({ supabase: { from: (table) => db.from(table) } }))
import { TERM_START } from '../../src/data/newCongress'
import { STATIC_PAGES } from '../../api/_lib/staticPages.js'
import IncomingCongress, { IncomingProfile } from '../../src/components/IncomingCongress'

const at = (path) => render(
  <HelmetProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/incoming-congress" element={<IncomingCongress />} />
    <Route path="/incoming-congress/:slug" element={<IncomingProfile />} />
  </Routes></MemoryRouter></HelmetProvider>)

describe('the page on the new Congress', () => {
  beforeEach(() => { vi.useFakeTimers({ now: TERM_START - 1000 }) })
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); db.reset() })
  const noon = () => act(() => vi.advanceTimersByTimeAsync(2000))

  it('lists both new members from Louisiana and dates the snapshot', () => {
    at('/incoming-congress')
    expect(screen.getByRole('link', { name: 'Gabe Firment' })).toHaveAttribute('href', '/incoming-congress/gabe-firment')
    expect(screen.getByRole('link', { name: 'Blake Miguez' })).toBeInTheDocument()
    expect(screen.getByText(/official House and Senate lists on December 28, 2026\./)).toBeInTheDocument()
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

  it('turns into who is new at noon, also on a page left open, and links the members our database has', async () => {
    db.responses.politicians = tableOf([{ id: 'M001212', name: 'Barry Moore', chamber: 'house', state: 'AL' }])
    const { container } = at('/incoming-congress')
    container.appendChild(document.createElement('style')).textContent = readFileSync('src/styles/Transition.css', 'utf8')
    const says = () => [screen.getByRole('heading', { level: 1 }).textContent, document.querySelector('.ip-lede').textContent]
    const server = () => [STATIC_PAGES['/incoming-congress'].h1, STATIC_PAGES['/incoming-congress'].lede]
    expect(says()).toEqual(server())
    expect(says()[0]).toBe('Who’s Joining Congress?')
    await noon()
    expect(says()).toEqual(server())
    expect(says()[0]).toBe('Who’s New in Congress?')
    expect(screen.getByRole('link', { name: 'Barry Moore' })).toHaveAttribute('href', '/politician/M001212-barry-moore')
    expect(getComputedStyle(screen.getByRole('link', { name: 'Barry Moore' }))).toMatchObject({ color: 'var(--accent)', textDecoration: 'underline' })
    // Not in our database yet: the name, and nothing to tap.
    expect(screen.getByText('Blake Miguez').tagName).toBe('STRONG')
    expect(document.querySelectorAll('a[href^="/incoming-congress/"]')).toHaveLength(0)
    // A saved link to a section goes on working, whatever the section is called now.
    expect(screen.getByRole('link', { name: 'Left the House' })).toHaveAttribute('href', '#Leaving-the-House')
    expect([...container.querySelectorAll('section[id]')].map((s) => s.id)).toEqual(['New-Senators', 'New-House-Members', 'Leaving-the-Senate', 'Leaving-the-House'])
  })

  it.each([
    ['comes back to the tab', { data: [], error: null }, () => document.dispatchEvent(new Event('visibilitychange'))],
    ['begins a search', { data: null, error: { message: 'down' } }, () => fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'gabe' } })],
  ])('shows a name without a link until the database has it, and asks again when the reader %s', async (_, nobody, again) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    db.responses.politicians = nobody
    at('/incoming-congress')
    await noon()
    expect(screen.getByText('Gabe Firment').tagName).toBe('STRONG')
    db.responses.politicians = tableOf([{ id: 'F000490', name: 'Gabe Firment', chamber: 'house', state: 'LA' }])
    await act(async () => again())
    expect(screen.getByRole('link', { name: 'Gabe Firment' })).toHaveAttribute('href', '/politician/F000490-gabe-firment')
  })

  it.each([
    ['sherrod-brown', 'Succeeded Jon Husted.', 'Took office in 2026.'],
    ['annie-andrews', 'Succeeded Darline Graham.', 'The New Congress'],
  ])('brings the profile of %s up to date at noon', async (slug, ...lines) => {
    at(`/incoming-congress/${slug}`)
    await noon()
    for (const line of lines) expect(screen.getByText(line)).toBeInTheDocument()
    expect(screen.queryByText('Already serving.')).toBeNull()
  })
})
