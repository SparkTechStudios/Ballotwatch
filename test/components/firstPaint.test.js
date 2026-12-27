// Value: protects=a page the server sent stays readable, with links, whatever becomes of the app;
//   fails_when=a stored session hides the page or its header for good, something else under that name counts as one, or a header
//     without the app has no links at some width;
//   why_new=a left-over session key left every public page blank while the app was missing, and the header lost its links from 941 to
//     1099 px without JavaScript (review of December 27, 2026); seam=the script in index.html, the site's CSS
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chrome } from '../../api/_lib/renderPage.js'
import { dressFor, onScreen } from '../helpers/window'

vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: vi.fn() } }))

const script = /<script>([\s\S]*?)<\/script>/.exec(readFileSync('index.html', 'utf8'))[1]
const start = () => new Function(script)()
const root = document.documentElement
const SESSION = JSON.stringify({ user: { id: 'u1' } })

let undress = () => {}
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  undress(); vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); document.body.innerHTML = ''
  for (const name of ['data-app', 'data-session', 'data-theme']) root.removeAttribute(name)
})

describe('the script before the first paint', () => {
  it.each([[SESSION, true], ['{}', false], ['null', false], ['x', false], ['{"user":{}}', false], [null, false]])('takes %s for a session: %s', (stored, yes) => {
    if (stored) localStorage.setItem('sb-abc-auth-token', stored)
    start()
    expect(root.hasAttribute('data-session')).toBe(yes)
    expect(root.hasAttribute('data-app')).toBe(true)
  })

  it('puts on the saved theme, and does without storage', () => {
    localStorage.setItem('bw-theme', 'dark')
    start()
    expect(root.getAttribute('data-theme')).toBe('dark')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(start).not.toThrow()
  })

  it('gives the page back to the website when the app does not come', () => {
    localStorage.setItem('sb-abc-auth-token', SESSION)
    start()
    vi.advanceTimersByTime(4000)
    expect(root.hasAttribute('data-session')).toBe(false)
    expect(root.hasAttribute('data-app')).toBe(false)
  })
})

describe('the page the server sent', () => {
  const links = () => [...document.querySelectorAll('.bw-masthead a')].filter(onScreen).map((a) => a.textContent)
  const ALL = ['BallotWatch', 'Members', 'How it works', 'The government', 'Ask your AI', 'For developers', 'Sign in', 'Find my reps']
  const send = (body) => { document.body.innerHTML = `<div id="root">${chrome(body)}</div>` }

  it.each([320, 390, 660, 661, 760, 940, 941, 1024, 1099, 1100, 1440])('has every link of the header without the app at %i px', (width) => {
    undress = dressFor(width)
    send('<p>Text</p>')
    expect(links()).toEqual(ALL)
  })

  it.each([[390, ['BallotWatch', 'Find my reps']], [1440, ALL]])('looks as it will with the app while that is on its way (%i px)', (width, there) => {
    undress = dressFor(width)
    start()
    send('<p>Text</p>')
    expect(links()).toEqual(there)
  })

  it.each([390, 1440])('is never hidden from somebody with a session (%i px)', (width) => {
    localStorage.setItem('sb-abc-auth-token', SESSION)
    undress = dressFor(width)
    start()
    send('<section class="ip-hero sky"><h1>Members of Congress</h1><p>Everybody with a recorded vote.</p></section>')
    for (const el of document.querySelectorAll('main, main *')) {
      expect(onScreen(el)).toBe(true)
      // The sky is not there, so its white words would be on white.
      expect(getComputedStyle(el).color).not.toMatch(/#fff|255, 255, 255/)
    }
    // The website's header would jump, so only its place is there until the app comes.
    expect(links()).toEqual([])
    vi.advanceTimersByTime(4000)
    expect(links()).toContain('Find my reps')
  })
})
