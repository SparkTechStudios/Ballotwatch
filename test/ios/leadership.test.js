import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import LEADERSHIP_TITLES from '../../src/data/leadership'

// The iPhone app has its own copy of the leaders' titles.
it('the iPhone app and the website name the same leaders', () => {
  const swift = readFileSync('ios/BallotWatch/Features/Members/MembersData.swift', 'utf8')
  const list = swift.split('static let byCongress')[1].split('/// Nobody')[0]
  const app = {}
  for (const [, congress, titles] of list.matchAll(/(\d{3}): \[([^\]]*)\]/g)) {
    app[congress] = Object.fromEntries([...titles.matchAll(/"(\w+)": "([^"]+)"/g)].map((m) => m.slice(1)))
  }
  expect(app).toEqual(LEADERSHIP_TITLES)
})
