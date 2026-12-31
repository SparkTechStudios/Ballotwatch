import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shell } from '../fixtures/pages.js'
import articles from '../../src/data/articles'
import ArticlePage from '../../src/components/ArticlePage'
import BlogPage from '../../src/components/BlogPage'

vi.mock('../../api/_lib/supabase.js', () => ({ supabaseAdmin: { from: vi.fn() } }))
vi.mock('../../src/utils/usePlatform', () => ({ usePlatform: () => false }))

import handler from '../../api/prerender.js'

// Regression: every blog address was answered with the bare app page, whose
// title, description and canonical are the homepage's.

const { rewrites } = JSON.parse(readFileSync('vercel.json', 'utf8'))

// Goes through the first matching rule of vercel.json, as a visitor's request does.
async function open(path, accept = 'text/html') {
  const rule = rewrites.find((r) => new RegExp(`^${r.source.replace(/:\w+\*/g, '.*').replace(/:\w+(?=\()/g, '').replace(/:\w+/g, '[^/]+')}$`).test(path))
  if (rule.destination === '/index.html') return { status: 200, html: shell, headers: {} }
  const query = Object.fromEntries(new URL(rule.destination.replace(':slug', path.split('/')[2]), 'https://x.test').searchParams)
  const headers = {}
  const res = { setHeader: (k, v) => { headers[k.toLowerCase()] = v }, end(html) { this.html = html } }
  await handler({ headers: { host: 'www.ballotwatch.io', accept }, query }, res)
  return { status: res.statusCode, html: res.html, headers }
}

const parse = (html) => new DOMParser().parseFromString(html, 'text/html')
const words = (el) => [...el.querySelectorAll('h1, h2, p')].map((n) => n.textContent)
const attr = (doc, selector, name = 'content') => [...doc.querySelectorAll(selector)].map((n) => n.getAttribute(name))

function react(path) {
  return render(
    <HelmetProvider><MemoryRouter initialEntries={[path]}><Routes>
      <Route path="/blog" element={<BlogPage />} />
      <Route path="/blog/:slug" element={<ArticlePage />} />
    </Routes></MemoryRouter></HelmetProvider>,
  )
}

function expectHead(doc, { path, title, description, type }) {
  const url = `https://www.ballotwatch.io${path}`
  expect(doc.title).toBe(`${title} | BallotWatch`)
  expect(attr(doc, 'link[rel="canonical"]', 'href')).toEqual([url])
  expect(attr(doc, 'meta[property="og:url"]')).toEqual([url])
  expect(attr(doc, 'meta[property="og:type"]')).toEqual([type])
  expect(attr(doc, 'meta[name="description"]')).toEqual([description])
  expect(attr(doc, 'meta[name="robots"]')).toEqual(['index, follow'])
}

describe('the blog before JavaScript runs', () => {
  beforeEach(() => {
    process.env.PRERENDER_SHELL_FROM_ORIGIN = '1'
    window.scrollTo = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => shell })))
  })
  afterEach(() => { delete process.env.PRERENDER_SHELL_FROM_ORIGIN; vi.unstubAllGlobals() })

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
    const doc = parse(html)
    expect(status).toBe(200)
    expectHead(doc, { path: `/blog/${slug}`, title: a.title, description: a.excerpt, type: 'article' })
    expect(doc.querySelectorAll('h1')).toHaveLength(1)
    expect(words(doc.querySelector('article'))).toEqual(words(react(`/blog/${slug}`).container))
    const [ld, ...more] = [...doc.querySelectorAll('script[type="application/ld+json"]')]
    expect(more).toEqual([])
    expect(ld.dataset.bwSsr).toBe(`/blog/${slug}`)
    expect(JSON.parse(ld.textContent)).toMatchObject({ '@type': 'Article', headline: a.title, datePublished: a.date })
  })

  it('leaves an address without an article, and deeper ones, as they were', async () => {
    for (const path of ['/blog/no-such-article', '/blog/constructor', '/blog/a/b']) {
      const { status, html, headers } = await open(path)
      expect([path, status, html === shell, headers['x-robots-tag']]).toEqual([path, 200, true, undefined])
    }
  })

  it('answers with the page also when Markdown is asked for', async () => {
    const { status, html, headers } = await open('/blog', 'text/markdown')
    expect([status, headers['content-type']]).toEqual([200, 'text/html; charset=utf-8'])
    expect(html).toContain('<h1>Blog</h1>')
  })
})
