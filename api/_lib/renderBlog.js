// Server-rendered blog: the list (/blog) and one article (/blog/:slug), from
// the same src/data/articles.js the React pages read. The markup and the head
// mirror BlogPage.jsx, ArticlePage.jsx and their <SEO> props; keep them in step
// (test/api/blogPages.test.jsx compares the two).

import articles from '../../src/data/articles.js'
import { BRAND } from '../../src/config/brand.js'
import { chrome, escapeHtml, injectIntoShell } from './renderPage.js'
import { SITE_ORIGIN as SITE } from './site.js'

export const BLOG_PATH = '/blog'

export const findArticle = (slug) => articles.find((a) => a.slug === slug) || null

const metaLine = (a, weekday) => escapeHtml([
  new Date(`${a.date}T00:00:00Z`).toLocaleDateString('en-US', { weekday, month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
  a.author,
  a.tags.join(', '),
].filter(Boolean).join(' · '))

export function renderBlogPage(shell) {
  const cards = articles.map((a) => `<a class="blog-card" href="${BLOG_PATH}/${escapeHtml(a.slug)}"><h2 class="blog-card-title">${escapeHtml(a.title)}</h2><p class="blog-card-excerpt">${escapeHtml(a.excerpt)}</p><p class="blog-card-meta">${metaLine(a)}</p></a>`).join('\n')
  return injectIntoShell(shell, {
    title: `Blog | ${BRAND.name}`,
    description: 'Civic education articles explaining how Congress works, legislation tracking, campaign finance, and public records.',
    canonical: `${SITE}${BLOG_PATH}`,
    ogType: 'website',
    body: chrome(`<div class="blog-page">
  <div class="blog-header sky"><h1>Blog</h1><p class="blog-subtitle">Nonpartisan explainers on how Congress works and who represents you.</p></div>
  <div class="blog-filters"><input type="search" placeholder="Search by title, topic or tag" aria-label="Search articles" class="field blog-search-input" disabled /></div>
  <p class="blog-results-info">${articles.length} articles</p>
  <div class="blog-grid">${cards}</div>
</div>`),
  })
}

export function renderArticlePage(shell, a) {
  const canonical = `${SITE}${BLOG_PATH}/${a.slug}`
  return injectIntoShell(shell, {
    title: `${a.title} | ${BRAND.name}`,
    description: a.excerpt,
    canonical,
    ogType: 'article',
    jsonLd: [{
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: a.title,
      datePublished: a.date,
      author: { '@type': 'Organization', name: a.author },
      description: a.excerpt,
      publisher: { '@type': 'Organization', name: BRAND.name },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    }],
    body: chrome(`<div class="article-page">
  <article class="article-content">
    <header class="article-header sky sky-plain sky-long"><h1 class="article-title">${escapeHtml(a.title)}</h1><p class="article-meta">${metaLine(a, 'long')}</p></header>
    <div class="article-body">${a.content.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}</div>
  </article>
  <a class="article-back btn-text" href="${BLOG_PATH}">Back to blog</a>
</div>`),
  })
}
