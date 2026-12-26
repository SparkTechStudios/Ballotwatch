import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { GLOSSARY, GLOSSARY_GROUPS } from '../../shared/glossary'
import { CIVICS_PRIMER } from '../../src/data/civicsPrimer'

// The iPhone app explains the same words as the site, from copies of its own.
it('the app has the glossary of the site (node scripts/sync-glossary.mjs)', () => {
  const { groups, order, terms } = JSON.parse(readFileSync('ios/BallotWatch/Resources/glossary.json', 'utf8'))
  expect(groups).toEqual(GLOSSARY_GROUPS)
  expect(order).toEqual(Object.keys(GLOSSARY))
  expect(terms).toEqual(Object.fromEntries(Object.entries(GLOSSARY).map(([id, { term, group, def }]) => [id, { term, group, def }])))
})

it('the app says the same about Congress in one minute', () => {
  const swift = readFileSync('ios/BallotWatch/Services/Glossary.swift', 'utf8')
  const primer = [...swift.slice(swift.indexOf('static let primer')).matchAll(/\("([^"]+)",\s+"([^"]+)",\s+"([^"]+)"\)/g)]
  expect(primer.map(([, title, body, term]) => ({ title, body: body.replaceAll('\\u{2019}', '’'), term })))
    .toEqual(CIVICS_PRIMER.map(({ title, body, term }) => ({ title, body, term })))
})
