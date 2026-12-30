import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { billSummary } from '../../api/_lib/billSummary.js'

const root = process.cwd()

describe('OpenAPI spec is served unchanged', () => {
  it('public/openapi.yaml matches docs/api/openapi.yaml', () => {
    const src = readFileSync(resolve(root, 'docs/api/openapi.yaml'), 'utf8')
    const served = readFileSync(resolve(root, 'public/openapi.yaml'), 'utf8')
    expect(served).toBe(src)
  })

  // Without quotes a colon and a space begin a new key, and no client can read the file any more.
  it('quotes every text with a colon in it', () => {
    const broken = []
    let block = -1 // how far in the key of a text of several lines ("|", ">") stands
    for (const line of readFileSync(resolve(root, 'docs/api/openapi.yaml'), 'utf8').split('\n')) {
      const indent = line.search(/\S/)
      if (indent < 0 || (block >= 0 && indent > block)) continue
      block = /: +[|>][+-]?$/.test(line) ? indent : -1
      if (/^\s*(- )?[\w$/{}.-]+: +(?!["'|>[{&*#])\S.*(: | #)/.test(line) || /: +"[^"]*$/.test(line)) broken.push(line)
    }
    expect(broken).toEqual([])
  })

  // The file says OpenAPI 3.1, which has no `nullable`: a client would refuse every null.
  it('says "null" in the type where a value can be missing', () => {
    const src = readFileSync(resolve(root, 'docs/api/openapi.yaml'), 'utf8')
    expect(src).toMatch(/^openapi: 3\.1/)
    expect(src).not.toContain('nullable')
    for (const field of ['crs_summary', 'summary', 'bill_summary']) expect(src).toMatch(new RegExp(`^ +${field}:\\n +type: \\[string, "null"\\]`, 'm'))
  })

  it('names every value of summary_source, and so does llms.txt', () => {
    const explained = (source_kind) => billSummary({ title: 'T' }, { explanation: 'It does this.', bill_title: 'T', source_kind }).summary_source
    const values = ['crs', ...['bill-text', 'bill-text-partial'].map(explained)]
    // What AI wrote from anything but the bill itself is no summary.
    for (const source_kind of ['crs-summary', 'title', '', null]) expect(explained(source_kind)).toBeNull()
    expect(billSummary({ crs_summary: 'It does this.' }).summary_source).toBe('crs')
    expect(readFileSync(resolve(root, 'docs/api/openapi.yaml'), 'utf8')).toContain(`enum: [${values.join(', ')}, null]`)
    const llms = readFileSync(resolve(root, 'public/llms.txt'), 'utf8')
    for (const value of values) expect(llms).toContain(`\`${value}\``)
  })

  it('declares the optional-auth and rate-limit contract', () => {
    const src = readFileSync(resolve(root, 'docs/api/openapi.yaml'), 'utf8')
    expect(src).toContain('security:\n  - {}\n  - bearerAuth: []')
    expect(src.match(/responses\/RateLimited"/g).length).toBeGreaterThanOrEqual(10)
    expect(src).toContain('headers/Link"')
  })
})
