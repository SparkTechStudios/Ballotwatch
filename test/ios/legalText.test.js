// @vitest-environment node
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: {} }))

import { staticMarkdown } from '../../api/_lib/renderHome.js'
import { STATIC_PAGES } from '../../api/_lib/staticPages.js'
import PrivacyPage from '../../src/components/PrivacyPage.jsx'
import TermsPage from '../../src/components/TermsPage.jsx'

// Before an account is made, the iPhone app shows the terms and the privacy
// notice as the website gives them in Markdown, and accepts only a whole page
// (`LegalText` in AgreeSheet.swift). Whoever changes these two lines, or a
// title, stops everybody with an app from the App Store from making an account.
const swift = readFileSync('ios/BallotWatch/Features/More/AgreeSheet.swift', 'utf8')
const [canonical, last] = swift.match(/forMachines = \["([^"]+)", "([^"]+)"\]/).slice(1)

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" }
const BLOCK = /<\/?(?:div|section|article|h[1-6]|p|ul|ol|li|dl|dt|dd|table|thead|tbody|tr|th|td|blockquote|button)\b[^>]*>/

/** Every heading, paragraph and point of the real page, in order. */
const ofThePage = (Page, path) => renderToStaticMarkup(
  createElement(HelmetProvider, { context: {} }, createElement(MemoryRouter, { initialEntries: [path] }, createElement(Page))),
).split(BLOCK)
  // A block of nothing but links leads on to other pages.
  .filter((text) => text.replace(/<a\b.*?<\/a>/gs, '').trim())
  .map((text) => text.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#x27);/g, (entity) => ENTITIES[entity]).replace(/\s+/g, ' ').trim())
  .filter(Boolean)

/** The same as the app shows them: a line each, without the marks of Markdown. */
const inTheApp = (lines) => lines.filter((line) => !line.startsWith(canonical) && !line.startsWith(last))
  .map((line) => line.replace(/^(#{1,3}|-) /, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*|`/g, ''))

describe.each([['/terms', TermsPage], ['/privacy', PrivacyPage]])('%s as the iPhone app reads it', (path, Page) => {
  const lines = staticMarkdown({ path, page: STATIC_PAGES[path] }).split('\n').map((line) => line.trim()).filter(Boolean)

  it('names itself, ends with the line for programs, and is whole', () => {
    expect(lines).toContain(`${canonical} https://www.ballotwatch.io${path}`)
    expect(lines.at(-1).startsWith(last)).toBe(true)
    expect(lines[0].toLowerCase()).toMatch(new RegExp(`^# ${path.slice(1)}`))
    expect(lines.length).toBeGreaterThan(12)
  })

  it('has every heading and every paragraph of the real page', () => {
    expect(inTheApp(lines)).toEqual(ofThePage(Page, path))
  })
})
