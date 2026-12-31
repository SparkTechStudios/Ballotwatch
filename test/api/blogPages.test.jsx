import { readFileSync } from 'node:fs'
import { fireEvent, render } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shell } from '../fixtures/pages.js'
import articles from '../../src/data/articles'
import ArticlePage from '../../src/components/ArticlePage'
import BlogPage from '../../src/components/BlogPage'
import ShutdownBanner from '../../src/components/ShutdownBanner'
import { FUNDING, deadlineEnd, nextDeadline } from '../../shared/funding'

vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: vi.fn() } }))
vi.mock('../../src/utils/usePlatform', () => ({ usePlatform: () => false }))

import handler from '../../api/prerender.js'
// Regression: every blog address was answered with the bare app page, whose title and canonical are the homepage's.
const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'))

// Goes through the first matching rule of vercel.json, as a visitor's request does.
async function open(path, accept = 'text/html') {
  const rule = rewrites.find((r) => new RegExp(`^${r.source.replace(/:\w+\*/g, '.*').replace(/:\w+(?=\()/g, '').replace(/:\w+/g, '[^/]+')}$`).test(path))
  if (!rule) return { status: 404 }
  if (rule.destination === '/index.html') return { status: 200, html: shell, headers: {} }
  const query = Object.fromEntries(new URL(rule.destination.replace(':slug', path.split('/')[2]), 'https://x.test').searchParams)
  const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v }, end(html) { this.html = html } }
  await handler({ headers: { host: 'www.ballotwatch.io', accept }, query }, res)
  return { status: res.statusCode, html: res.html, headers: res.headers }
}

const parse = (html) => new DOMParser().parseFromString(html, 'text/html')
const words = (el) => [...el.querySelectorAll('h1, h2, p')].map((n) => n.textContent)
const attr = (doc, selector, name = 'content') => [...doc.querySelectorAll(selector)].map((n) => n.getAttribute(name))

const react = (path) => render(
  <HelmetProvider><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/blog" element={<BlogPage />} /><Route path="/blog/:slug" element={<ArticlePage />} />
  </Routes></MemoryRouter></HelmetProvider>,
)

function expectHead(doc, { path, title, description, type }) {
  const url = `https://www.ballotwatch.io${path}`
  expect(doc.title).toBe(`${title} | BallotWatch`)
  expect(attr(doc, 'link[rel="canonical"]', 'href')).toEqual([url])
  expect(attr(doc, 'meta[property="og:url"]')).toEqual([url])
  expect(attr(doc, 'meta[property="og:type"]')).toEqual([type])
  expect(attr(doc, 'meta[name="description"]')).toEqual([description])
  expect(attr(doc, 'meta[name="robots"]')).toEqual(['index, follow'])
}

beforeEach(() => {
  process.env.PRERENDER_SHELL_FROM_ORIGIN = '1'
  window.scrollTo = vi.fn()
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => shell })))
})
afterEach(() => { delete process.env.PRERENDER_SHELL_FROM_ORIGIN; vi.unstubAllGlobals() })

describe('the blog before JavaScript runs', () => {
  it('lists every article under its own title and address', async () => {
    const { status, html, headers } = await open('/blog')
    const doc = parse(html)
    expect([status, headers['x-ballotwatch-prerender']]).toEqual([200, 'index'])
    expectHead(doc, { path: '/blog', title: 'Blog', type: 'website', description: 'Civic education articles explaining how Congress works, legislation tracking, campaign finance, and public records.' })
    expect(attr(doc, '.blog-card', 'href')).toEqual(articles.map((a) => `/blog/${a.slug}`))
    expect(words(doc.querySelector('.blog-page'))).toEqual(words(react('/blog').container))
    expect(html).toContain('/assets/index-abc123.js')
  })

  it.each(articles.map((a) => [a.slug, a]))('/blog/%s is a page of its own with the text React shows', async (slug, a) => {
    const { status, html } = await open(`/blog/${slug}`)
    expect(status).toBe(200)
    const doc = parse(html)
    expectHead(doc, { path: `/blog/${slug}`, title: a.title, description: a.excerpt, type: 'article' })
    expect(doc.querySelectorAll('h1')).toHaveLength(1)
    expect(words(doc.querySelector('article'))).toEqual(words(react(`/blog/${slug}`).container))
    const ld = doc.querySelector('script[type="application/ld+json"]')
    expect(attr(doc, 'script[type="application/ld+json"]', 'data-bw-ssr')).toEqual([`/blog/${slug}`])
    expect(JSON.parse(ld.textContent)).toMatchObject({ '@type': 'Article', headline: a.title, datePublished: a.date })
  })

  it('leaves an address without an article, and deeper ones, as they were', async () => {
    for (const path of ['/blog/no-such-article', '/blog/constructor', '/blog/a/b']) {
      const { status, html, headers } = await open(path)
      expect([path, status, html === shell, headers['x-robots-tag']]).toEqual([path, 200, true, undefined])
    }
    expect((await open('/blog/feed.xml')).status).toBe(404)
  })

  it('answers with the page also when Markdown is asked for', async () => {
    const { html, headers } = await open('/blog', 'text/markdown')
    expect([headers['content-type'], html.includes('<h1>Blog</h1>')]).toEqual(['text/html; charset=utf-8', true])
  })
})

// The server's page is on the screen while the app downloads: what somebody aims at or reads has to stay where it is.
describe('the blog while the app starts', () => {
  const [{ slug }, other] = articles
  const end = deadlineEnd(nextDeadline(FUNDING).date).getTime()
  const COUNTDOWN = '2d 5h until the funding deadline'
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: end - 53 * 3600e3 }) })
  afterEach(() => {
    vi.useRealTimers(); sessionStorage.clear(); localStorage.clear(); document.body.innerHTML = ''
    window.history.replaceState(null, '', '/')
    for (const name of ['data-app', 'data-session']) document.documentElement.removeAttribute(name)
  })

  // As the browser does it: the page, then the script in it.
  async function arrive(path) {
    document.body.innerHTML = parse((await open(path)).html).body.innerHTML
    for (const script of document.querySelectorAll('.app > script')) new Function(script.textContent)()
  }
  const place = () => document.querySelector('.app > .shutdown-banner')
  it.each(['/blog', `/blog/${slug}`])('keeps the place of the shutdown notice on %s, until the first frame of the app has it', async (path) => {
    await arrive(path)
    const kept = place()
    expect(kept.compareDocumentPosition(document.querySelector('.is-server')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(kept.querySelector('.shutdown-banner__countdown').textContent).toBe(COUNTDOWN)
    const parts = (el) => [...el.querySelectorAll('[class^="shutdown-banner__"]:not(.shutdown-banner__level)')].map((n) => n.className)
    const app = parse(renderToStaticMarkup(<MemoryRouter><ShutdownBanner /></MemoryRouter>))
    expect(parts(kept)).toEqual(parts(app))
    expect(app.querySelector('.shutdown-banner__countdown').textContent).toBe(COUNTDOWN)
  })

  it('keeps no place for a notice that was closed or has run out', async () => {
    for (const change of [() => sessionStorage.setItem('shutdownBannerDismissed', 'true'), () => { sessionStorage.clear(); vi.setSystemTime(end) }]) {
      change()
      await arrive('/blog')
      expect(place()).toBeNull()
    }
  })

  it('leaves a reader where they are in the article, and starts the next one at the top', async () => {
    await arrive(`/blog/${slug}`)
    vi.resetModules()
    const { default: Fresh } = await import('../../src/components/ArticlePage')
    const { MemoryRouter: Router, Route: At, Routes: All, Link } = await import('react-router-dom')
    const { HelmetProvider: Helmet } = await import('react-helmet-async')
    const page = render(<Helmet><Router initialEntries={[`/blog/${slug}`]}><Link to={`/blog/${other.slug}`}>Next</Link><All><At path="/blog/:slug" element={<Fresh />} /></All></Router></Helmet>)
    expect(window.scrollTo).not.toHaveBeenCalled()
    fireEvent.click(page.getByText('Next'))
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0)
  })

  // Regression: after four seconds the header grew and "Find my reps" moved, and both went back when a slow app came.
  it.each(['/blog', `/blog/${slug}`])('keeps %s as it is also when the app needs longer than four seconds', (path) => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', path)
    localStorage.setItem('sb-abc-auth-token', '{"user":{"id":"u1"}}')
    new Function(/<script>([\s\S]*?)<\/script>/.exec(readFileSync('index.html', 'utf8'))[1])()
    vi.advanceTimersByTime(60000)
    expect(document.documentElement.getAttributeNames()).toEqual(expect.arrayContaining(['data-app', 'data-session']))
  })

  it('leaves a signed-in reader room for the menu button above the article', async () => {
    // jsdom gives the cover the spacing of the page around it, so ask the rule itself.
    const [, selector] = /@media \(max-width: 1099\.98px\) \{[^{}]*?([^{}/]+) \{ padding-top: 72px; \}/.exec(readFileSync('src/styles/Platform.css', 'utf8'))
    await arrive(`/blog/${slug}`)
    expect(document.querySelector(selector)).toBeNull()
    document.documentElement.setAttribute('data-session', '')
    expect(document.querySelector(selector).className).toContain('article-header')
  })
})
