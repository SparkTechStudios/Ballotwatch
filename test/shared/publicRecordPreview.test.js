import { describe, expect, it, vi } from 'vitest'
import { publicRecordPreviewOptions } from '../../shared/publicRecordPreview.js'

const origin = 'https://preview-data.example'
const voteUrl = origin + '/rest/v1/votes?select=position'

describe('public-record preview access', () => {
  it.each(['votes', 'bills', 'bill_explanations'])('reads %s, which record pages and the API are made of', async (table) => {
    const upstream = vi.fn().mockResolvedValue(new Response('[]'))
    const { global: { fetch } } = publicRecordPreviewOptions(origin, 'public-key', upstream)
    expect((await fetch(`${origin}/rest/v1/${table}?select=id`)).status).toBe(200)
    expect((await fetch(`${origin}/rest/v1/${table}`, { method: 'POST' })).status).toBe(403)
    expect(upstream).toHaveBeenCalledTimes(1)
  })

  it('only forwards public data reads, using the anonymous key and rejecting redirects', async () => {
    const response = new Response('[]')
    const upstream = vi.fn().mockResolvedValue(response)
    const { auth, global: { fetch } } = publicRecordPreviewOptions(origin, 'public-key', upstream)
    const result = await fetch(voteUrl, { method: 'HEAD', headers: { authorization: 'Bearer session' } })
    expect(result).toBe(response)
    expect(auth.persistSession).toBe(false)
    const [url, options] = upstream.mock.calls[0]
    expect(url).toBe(voteUrl)
    expect(options.method).toBe('HEAD')
    expect(options.redirect).toBe('error')
    expect(options.headers.get('authorization')).toBe('Bearer public-key')
  })

  it('does not forward Auth, mutations, RPCs, private tables, or requests to other hosts', async () => {
    const upstream = vi.fn()
    const { global: { fetch } } = publicRecordPreviewOptions(origin, 'public-key', upstream)
    for (const [url, options] of [
      [origin + '/auth/v1/settings'],
      [origin + '/rest/v1/profiles'],
      [origin + '/rest/v1/rpc/counter'],
      [origin + '/rest/v1/votes', { method: 'POST' }],
      ['https://other.example/rest/v1/votes'],
      [new Request(voteUrl, { method: 'DELETE' })],
    ]) {
      expect((await fetch(url, options)).status).toBe(403)
    }
    expect(upstream).not.toHaveBeenCalled()
  })
})
