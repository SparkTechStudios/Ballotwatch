// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: {} }))

import { staticMarkdown } from '../../api/_lib/renderHome.js'
import { STATIC_PAGES } from '../../api/_lib/staticPages.js'

// Before an account is made, the iPhone app shows the terms and the privacy
// notice as the website gives them in Markdown, and accepts only a whole page
// (`LegalText` in AgreeSheet.swift). Whoever changes these two lines stops
// everybody with an app from the App Store from making an account.
const swift = readFileSync('ios/BallotWatch/Features/More/AgreeSheet.swift', 'utf8')
const [canonical, last] = swift.match(/forMachines = \["([^"]+)", "([^"]+)"\]/).slice(1)

describe.each(['/terms', '/privacy'])('%s as the iPhone app reads it', (path) => {
  const lines = staticMarkdown({ path, page: STATIC_PAGES[path] }).split('\n').map((line) => line.trim()).filter(Boolean)

  it('names itself, ends with the line for programs, and is whole', () => {
    expect(lines).toContain(`${canonical} https://www.ballotwatch.io${path}`)
    expect(lines.at(-1).startsWith(last)).toBe(true)
    expect(lines[0]).toMatch(/^# /)
    expect(lines.length).toBeGreaterThan(12)
  })
})
