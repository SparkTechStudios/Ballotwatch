import { expect, it } from 'vitest'
import { sharePhrase, wholePercent } from '../../shared/percent.js'

it.each([[0, 10, 0], [10, 10, 100], [578, 579, 99], [1, 579, 1], [863, 914, 94], [1, 0, null], [1, 2, 50]])('%i of %i is %s', (part, whole, expected) => {
  expect(wholePercent(part, whole)).toBe(expected)
})

it.each([[0, 10, '0%'], [10, 10, '100%'], [578, 579, 'over 99%'], [1, 579, 'under 1%'], [85, 999, '9%'], [0, 0, '0%']])('%i of %i in words is %s', (part, whole, expected) => {
  expect(sharePhrase(part, whole)).toBe(expected)
})
