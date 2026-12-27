import '@testing-library/jest-dom/vitest'
// Value: protects=/ask-your-ai and the landing's example: one server address everywhere, every claim about the server is one of its tools,
//     and an assistant's answer is shown as it was given, with sources that lead somewhere;
//   fails_when=the address differs from the server's, a tool goes away or appears that the page does not say, an answer loses its source or
//     its date, or raw Markdown shows; why_new=the page is new; seam=clipboard
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const auth = vi.hoisted(() => ({ user: null, loading: false }))
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: vi.fn() } }))
vi.mock('../../src/services/memberRecord', () => ({ getMemberRecord: vi.fn().mockResolvedValue(null) }))
vi.mock('../../src/services/floorVotes', async (original) => ({ ...(await original()), getRecentFloorVotes: vi.fn().mockResolvedValue([]) }))

import AskYourAiPage from '../../src/components/AskYourAiPage'
import AskExchange from '../../src/components/AskExchange'
import Landing from '../../src/components/Landing'
import { ASKED_ON, CONNECT, EXAMPLES, HOME_EXAMPLE, LOOKS_UP, MCP_URL } from '../../src/data/askYourAi'
import { HOME_FEATURES } from '../../src/data/homeSeo'
import { TOOLS } from '../../api/mcp.js'
import { homeMarkdown, renderHomeBody, renderStaticPage, staticMarkdown } from '../../api/_lib/renderHome.js'
import { STATIC_PAGES } from '../../api/_lib/staticPages.js'

const show = (page) => render(<HelmetProvider><MemoryRouter>{page}</MemoryRouter></HelmetProvider>)
const read = (file) => readFileSync(resolve(process.cwd(), file), 'utf8')

beforeEach(() => {
  auth.user = null
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })
})
afterEach(() => { cleanup(); vi.useRealTimers(); delete window.IntersectionObserver })

describe('Ask your AI', () => {
  it('has the address of the server, the same one that agents and developers are given', () => {
    show(<AskYourAiPage />)
    expect(screen.getByLabelText('MCP server address')).toHaveValue(MCP_URL)
    for (const file of ['public/llms.txt', 'src/components/DeveloperPortal.jsx', 'public/.well-known/mcp/server-card.json']) expect([file, read(file).includes(MCP_URL)]).toEqual([file, true])
    const commands = CONNECT.flatMap((way) => way.code || [])
    expect(commands.length).toBeGreaterThan(2)
    commands.forEach((line) => expect(line.endsWith(MCP_URL)).toBe(true))
  })

  it('copies the address and says so, also to a screen reader', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    show(<AskYourAiPage />)
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('The address is copied.'))
    expect(writeText).toHaveBeenCalledWith(MCP_URL)
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  // What the page says it can look up, next to the tools that do it. A new tool has to be added here, and to the page if a reader gets something new.
  it('promises what the server has, and leaves none of its tools out', () => {
    const by = {
      'Who represents you': ['find_representatives'],
      'How they voted': ['get_member_votes', 'get_roll_call', 'get_recent_votes'],
      'A member’s record': ['search_members', 'get_member', 'get_member_record'],
      'What a bill does': ['get_bill', 'explain_bill'],
      'Bills on a topic': ['search_bills'],
      'What they wrote': ['get_member_bills'],
      'Two members side by side': ['compare_members'],
      'This week in the House': ['get_floor_schedule'],
    }
    expect(LOOKS_UP.map(([title]) => title)).toEqual(Object.keys(by))
    const generic = ['search', 'fetch'] // the pair ChatGPT calls, over the same records
    expect([...Object.values(by).flat(), ...generic].sort()).toEqual(TOOLS.map((tool) => tool.name).sort())
  })

  it('shows every answer with its day, its official source and links that lead to a record', () => {
    const { container } = show(<AskYourAiPage />)
    expect(container.querySelector('.ask-intro')).toHaveTextContent(`We asked Claude on ${ASKED_ON}`)
    const answers = [...container.querySelectorAll('.ask-answer')]
    expect(answers).toHaveLength(EXAMPLES.length)
    for (const answer of answers) {
      const links = [...answer.querySelectorAll('a')].map((a) => a.getAttribute('href'))
      expect(links.some((href) => /^https:\/\/(clerk\.house\.gov\/Votes\/\d+|www\.senate\.gov\/legislative\/LIS\/roll_call_votes\/.+\.htm)$/.test(href))).toBe(true)
      expect(links.some((href) => /^\/(vote|bill|politician)\//.test(href))).toBe(true)
      expect(answer.textContent).not.toMatch(/\*\*|\]\(|^- /)
    }
  })

  it('keeps every word of an answer', () => {
    for (const example of [HOME_EXAMPLE, ...EXAMPLES]) {
      const { container, unmount } = show(<AskExchange example={example} />)
      const plain = (text) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[(.+?)\]\(.+?\)/g, '$1').replace(/^- /gm, '').replace(/\s+/g, '')
      const shown = [...container.querySelectorAll('.ask-answer > :not(.ask-looked)')].map((n) => n.textContent).join('')
      expect(shown.replace(/\s+/g, '')).toBe(plain(example.answer))
      expect(container.querySelector('.ask-question')).toHaveTextContent(example.question)
      unmount()
    }
  })
})

describe('the example on the landing page', () => {
  it('is Claude’s answer with its day, and leads to the page', () => {
    const { container } = show(<Landing />)
    const section = container.querySelector('.home-ask')
    expect(section.querySelector('h2')).toHaveTextContent('Ask Your Own AI')
    expect(section.querySelector('.ask-question')).toHaveTextContent(HOME_EXAMPLE.question)
    expect(section.querySelector('.home-ask-note')).toHaveTextContent(`Claude’s answer on ${ASKED_ON}, word for word.`)
    expect(section.querySelector('a.btn-outline')).toHaveAttribute('href', '/ask-your-ai')
    // The server says the same to readers without JavaScript.
    const words = section.querySelector('.say p').textContent
    expect(HOME_FEATURES.find((f) => f.id === 'ask')).toMatchObject({ title: 'Ask Your Own AI', body: words, href: '/ask-your-ai', label: 'Connect your AI' })
  })

  it('arrives once the reader is there, and is simply there with reduced motion or without an observer', () => {
    const chat = (c) => c.querySelector('.ask-chat').className
    let arrive
    window.IntersectionObserver = class { constructor(seen) { arrive = seen } observe() {} disconnect() {} }
    const moving = show(<AskExchange example={HOME_EXAMPLE} play />)
    expect(chat(moving.container)).toContain('is-waiting')
    act(() => arrive([{ isIntersecting: false }]))
    expect(chat(moving.container)).toContain('is-waiting')
    act(() => arrive([{ isIntersecting: true }]))
    expect(chat(moving.container)).not.toContain('is-waiting')
    cleanup()
    window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
    expect(chat(show(<AskExchange example={HOME_EXAMPLE} play />).container)).not.toContain('is-waiting')
    cleanup()
    delete window.IntersectionObserver
    expect(chat(show(<AskExchange example={HOME_EXAMPLE} play />).container)).not.toContain('is-waiting')
  })
})

describe('what readers without JavaScript and agents get', () => {
  const page = { path: '/ask-your-ai', page: STATIC_PAGES['/ask-your-ai'] }
  const commands = CONNECT.flatMap((way) => way.code || [])

  it('has the address and every command, in HTML and in Markdown', () => {
    const html = renderStaticPage(read('index.html'), page)
    const markdown = staticMarkdown(page).split('\n')
    expect(commands).toEqual([`claude mcp add --transport http ballotwatch ${MCP_URL}`, `codex mcp add ballotwatch --url ${MCP_URL}`, MCP_URL])
    for (const line of commands) {
      expect(html).toContain(`<code>${line}</code>`)
      // A line of its own, so that nothing sticks to it when it is copied.
      expect(markdown).toContain(line)
    }
    // The steps say "the address" and "the address above".
    const first = (text) => text.indexOf(MCP_URL)
    expect(first(html.slice(html.indexOf('<main')))).toBeLessThan(html.slice(html.indexOf('<main')).indexOf('Paste the address'))
    expect(first(staticMarkdown(page))).toBeLessThan(staticMarkdown(page).indexOf('Paste the address'))
  })

  it('has the landing’s example with its day and its sources', () => {
    const html = renderHomeBody({})
    expect(html).toContain(HOME_EXAMPLE.question)
    const [, vote] = /\[BallotWatch\]\((.+?)\)/.exec(HOME_EXAMPLE.answer)
    expect(html).toContain(`<a href="${vote}">BallotWatch</a>`)
    expect(html).toContain('<strong>Jon Ossoff</strong>')
    expect(html).toContain(`Claude’s answer on ${ASKED_ON}, word for word`)
    expect(html).not.toMatch(/\*\*|\]\(/)
    expect(homeMarkdown({})).toContain(HOME_EXAMPLE.answer)
  })
})
