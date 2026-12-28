import { describe, it, expect } from 'vitest'
import { __internal, narrateVotes } from '../../src/services/votingPatternNarration.js'

const { templateNarration } = __internal

describe('templateNarration', () => {
  it.each([
    ['Yea', 1, 1, 'Democrats', 'Voted yes, like most Democrats.'],
    ['Nay', 1, 0, 'Republicans', 'Voted no, like most Republicans.'],
    ['Nay', 0, 1, 'Democrats', 'Voted no. Most Democrats voted yes.'],
    ['Yea', 0, 0, 'Republicans', 'Voted yes. Most Republicans voted no.'],
    // Nobody to compare with, or nothing on record about the others.
    ['Yea', null, null, 'Democrats', 'Voted yes.'],
    ['Nay', null, null, null, 'Voted no.'],
  ])('%s, matched %s: says who voted how', (position, matched, pDir, others, said) => {
    expect(templateNarration({ position }, matched, pDir, others)).toBe(said)
  })
})

describe('narrateVotes', () => {
  it('returns complete record-based narration without a network dependency', async () => {
    const annotated = [{ vote: { position: 'Yea', bill: { title: 'H.R. 42 Test Act' } }, matched: 1, pDir: 1, others: 'Democrats' }]
    await expect(narrateVotes(annotated)).resolves.toEqual({ narrations: ['Voted yes, like most Democrats.'], degraded: false })
  })
})
