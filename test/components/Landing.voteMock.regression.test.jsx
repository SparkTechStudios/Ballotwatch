import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const { services } = vi.hoisted(() => ({
  services: {
    getRecentFloorVotes: vi.fn(),
    getRecentBills: vi.fn(),
    getFeaturedMembers: vi.fn(),
    getTrendingBills: vi.fn(),
    getDistrictFromAddress: vi.fn(),
    saveUserAddress: vi.fn(),
  },
}))

vi.mock('../../src/services/floorVotes', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getRecentFloorVotes: services.getRecentFloorVotes }
})
vi.mock('../../src/services/memberRecord', () => ({
  getMemberRecord: vi.fn().mockResolvedValue(null),
}))
vi.mock('../../src/services/congress', () => ({
  getRecentBills: services.getRecentBills,
  getFeaturedMembers: services.getFeaturedMembers,
  getTrendingBills: services.getTrendingBills,
}))
vi.mock('../../src/services/userService', () => ({
  saveUserAddress: services.saveUserAddress,
}))
vi.mock('../../src/services/district', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getDistrictFromAddress: services.getDistrictFromAddress }
})

import Landing from '../../src/components/Landing'

const LOOKUP = '/auth?mode=signup&next=%2Ffind-my-representative'

function renderLanding() {
  return render(
    <HelmetProvider>
      <MemoryRouter>
        <Landing />
      </MemoryRouter>
    </HelmetProvider>
  )
}

beforeEach(() => {
  Object.values(services).forEach((m) => m.mockReset())
  services.getRecentBills.mockResolvedValue([])
  services.getFeaturedMembers.mockResolvedValue([])
  services.getTrendingBills.mockResolvedValue([])

  // jsdom ships neither of these, and Landing uses both (reduced-motion query,
  // reveal animations, the scroll-triggered closing clip).
  window.matchMedia = vi.fn().mockReturnValue({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  window.IntersectionObserver = class {
    constructor(cb) { this.cb = cb }
    // Reveal straight away so rows aren't left at opacity 0.
    observe(el) { this.cb([{ isIntersecting: true, target: el }]) }
    unobserve() {}
    disconnect() {}
  }
  window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
  window.HTMLMediaElement.prototype.pause = vi.fn()
})

afterEach(cleanup)

describe('Landing: one real vote, told top to bottom (Big Sky, 2026-12-25)', () => {
  it('names the one primary action the same way in the hero and the closing band', () => {
    const { container } = renderLanding()
    const hero = container.querySelector('.hero .btn-primary')
    const band = container.querySelector('.finale .lookup-action')
    for (const action of [hero, band]) {
      expect(action.textContent).toBe('Find my reps')
      expect(action.querySelector('svg')).toBeNull()
    }
    expect(band.getAttribute('href')).toBe(LOOKUP)
    expect(container.querySelector('.finale input')).toBeNull()
  })

  it('asks for five digits before it leaves the page, and looks nothing up here', () => {
    const { container } = renderLanding()
    const form = container.querySelector('.hero form')
    fireEvent.change(screen.getByLabelText('ZIP code'), { target: { value: '12ab' } })
    fireEvent.submit(form)
    expect(container.querySelector('.zip-field-note').textContent).toBe('Enter a five-digit ZIP code.')
    expect(sessionStorage.getItem('bw-pending-zip')).toBeNull()
    expect(services.getDistrictFromAddress).not.toHaveBeenCalled()
  })

  it('shows every senator once, grouped by their vote, each with a spoken label', () => {
    const { container } = renderLanding()
    const crowd = screen.getByRole('group', { name: 'All 100 senators, grouped by vote' })
    expect(crowd.querySelectorAll('.crowd-yes .crowd-face')).toHaveLength(71)
    expect(crowd.querySelectorAll('.crowd-no .crowd-face')).toHaveLength(27)
    expect(crowd.querySelectorAll('.crowd-absent .crowd-face')).toHaveLength(2)
    expect([...crowd.querySelectorAll('.crowd-count')].map((n) => n.textContent)).toEqual(['71 Yes', '27 No'])
    const hoeven = screen.getByRole('button', { name: 'John Hoeven, Republican, North Dakota. Voted no.' })
    fireEvent.click(hoeven)
    expect(hoeven.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('.crowd-pop a').getAttribute('href')).toBe('/politician/H001061-john-hoeven')
    fireEvent.keyDown(hoeven, { key: 'Escape' })
    expect(container.querySelector('.crowd-pop')).toBeNull()
  })

  it('says the bill summary is AI-written and links the bill, the vote and the official count', () => {
    const { container } = renderLanding()
    const does = container.querySelector('.does')
    expect(does.textContent).toContain('Plain English summary, written by AI from the bill text.')
    const hrefs = [...does.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(expect.arrayContaining(['/bill/119/s/4668', '/vote/119/senate/2/333', '/this-week']))
    expect(hrefs.some((h) => h.startsWith('https://www.senate.gov/'))).toBe(true)
  })

  it('answers common questions in an FAQ', () => {
    const { container } = renderLanding()
    // Each question opens its answer in place (2026-11-16); one group, so
    // opening one closes the last.
    const items = [...container.querySelectorAll('.faq details.faq-item')]
    expect(items.length).toBeGreaterThanOrEqual(5)
    items.forEach((d) => {
      expect(d.getAttribute('name')).toBe('landing-faq')
      expect(d.querySelector('summary').textContent.trim()).toMatch(/\?$/)
      expect(d.querySelector('p').textContent.length).toBeGreaterThan(20)
    })
    expect(container.querySelector('.faq').textContent).toMatch(/Can I contact my representative from here\?/)
    // No link in the section head: links sit at the foot of a section.
    expect(container.querySelector('.faq a')).toBeNull()
  })
})

describe('Landing: what stays off the home page', () => {
  it('keeps the homepage focused on congressional records', () => {
    const { container } = renderLanding()
    expect(container.querySelector('.hero-title').textContent).toBe('Congress, In Plain English.')
    expect(container.querySelector('.hero-mission').textContent).toContain('how your senators and House member voted')
    expect(container.querySelector('video, .primer, .more-records, .gov-ladder, .bill-reader')).toBeNull()
    expect(container.querySelector('details:not(.faq-item)')).toBeNull()
    expect(services.getTrendingBills).not.toHaveBeenCalled()
  })

  it('never mentions offices, the members list or a price (2026-11-17)', () => {
    const { container } = renderLanding()
    expect(container.querySelector('.feature-offices')).toBeNull()
    expect(container.querySelector('a[href="/offices"]')).toBeNull()
    expect(container.querySelector('a[href="/all"]')).toBeNull()
    expect(container.textContent).not.toMatch(/free trial|pilot|pricing|per month/i)
  })

  it('has no dark concept band, no offices band and no italic headline accents', () => {
    const { container } = renderLanding()
    expect(container.querySelector('.ai')).toBeNull()
    expect(container.querySelector('.offices-band')).toBeNull()
    expect(container.querySelectorAll('h1 em, h2 em, h3 em').length).toBe(0)
    expect(container.textContent).not.toMatch(/what we’re building toward/i)
  })

  it('keeps the ZIP privacy claim in the FAQ, not under the hero lookup', () => {
    const { container } = renderLanding()
    expect(container.querySelector('.lookup-hint')).toBeNull()
    const faq = container.querySelector('.faq').textContent
    expect(faq.match(/Your ZIP code never reaches our servers\./g)).toHaveLength(1)
  })

  it('has no small labels above the feature headlines', () => {
    const { container } = renderLanding()
    expect(container.querySelectorAll('.features .section-kicker').length).toBe(0)
    expect(container.querySelector('.primer-kicker')).toBeNull()
  })
})
