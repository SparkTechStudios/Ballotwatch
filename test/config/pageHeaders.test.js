import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const { headers: rules } = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'))

// What Vercel adds to the answer for a path: every matching rule, the last one wins.
function headersFor(path) {
  const sent = {}
  for (const rule of rules) {
    if (!new RegExp(`^${rule.source}$`).test(path)) continue
    for (const { key, value } of rule.headers) sent[key.toLowerCase()] = value
  }
  return sent
}

describe('standard browser headers', () => {
  it.each([
    '/',
    '/auth',
    '/auth/callback',
    '/my-representative',
    '/politician/B001257',
    '/vote/119/house/1/7',
    '/s/bill/119/hr/1',
    '/index.html',
    '/assets/app.js',
    '/openapi.yaml',
    '/data/full/manifest.json',
    '/api/v1/members',
    '/mcp',
  ])('are sent with %s', (path) => {
    expect(headersFor(path)).toMatchObject({
      'content-security-policy': "frame-ancestors 'self'",
      'x-frame-options': 'SAMEORIGIN',
      'x-content-type-options': 'nosniff',
    })
  })

  it('leave the stricter policy of the proxy to the proxy', () => {
    const sent = headersFor('/api/proxy/congress/bill/119/hr/1')
    expect(sent).not.toHaveProperty('content-security-policy')
    expect(sent).toMatchObject({ 'x-frame-options': 'SAMEORIGIN', 'x-content-type-options': 'nosniff' })
  })

  it('keep the rules that a path already had', () => {
    expect(headersFor('/auth')['x-robots-tag']).toBe('noindex, follow')
    expect(headersFor('/assets/app.js')['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(headersFor('/openapi.yaml')['access-control-allow-origin']).toBe('*')
  })
})
