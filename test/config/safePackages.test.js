import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The first version of each package without the holes found on 2026-12-27.
// Most of them only come in through another package, so package.json alone does
// not show them: the lock file says what is really installed.
const SAFE_FROM = {
  '@modelcontextprotocol/sdk': '1.32.0',
  axios: '1.22.0',
  'body-parser': '2.4.0',
  'cross-spawn': '7.1.1',
  'd3-color': '3.1.0',
  'follow-redirects': '1.16.2',
  'proxy-addr': '2.0.8',
  'react-router': '7.18.5',
  sharp: '0.35.5',
  ws: '8.23.0',
  zod: '4.6.6',
}

const { packages } = JSON.parse(readFileSync(resolve(process.cwd(), 'package-lock.json'), 'utf8'))

function isAtLeast(version, floor) {
  const [have, need] = [version, floor].map((v) => v.split('.').map((part) => parseInt(part, 10)))
  const at = have.findIndex((part, i) => part !== need[i])
  return at === -1 || have[at] > need[at]
}

describe('installed packages', () => {
  it.each(Object.entries(SAFE_FROM))('has no copy of %s older than %s', (name, floor) => {
    const copies = Object.entries(packages).filter(([path]) => path.endsWith(`node_modules/${name}`))
    const old = copies.filter(([, { version }]) => !isAtLeast(version, floor))
    expect(old.map(([path, { version }]) => `${path} ${version}`)).toEqual([])
  })
})
