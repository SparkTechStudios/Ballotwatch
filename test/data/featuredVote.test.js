// Value: protects=the home page's example vote matching the official count, every senator having a portrait and an official contact page, and the page not going stale when the 120th Congress begins;
//   fails_when=a row is dropped or mistyped, a contact link leaves senate.gov, a portrait file is missing, or a departed senator can still be written to after January 3, 2027;
//   why_new=src/data/featuredVote.js and newCongress.js are new; seam=none
import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { FEATURED_VOTES, senatorsToWrite } from '../../src/data/featuredVote.js'
import { TERM_START, newSenatorsCopy } from '../../src/data/newCongress.js'
import { senators as arriving } from '../../src/data/transition.js'
import { crowdLayout } from '../../src/components/VoteCrowd.jsx'

const count = (vote) => FEATURED_VOTES.filter((v) => v.vote === vote).length

describe('featured vote', () => {
  it('is Senate roll call 333: 71 yes, 27 no, 2 not voting, two per state', () => {
    expect([count('yes'), count('no'), count('absent')]).toEqual([71, 27, 2])
    expect(new Set(FEATURED_VOTES.map((v) => v.id)).size).toBe(100)
    const perState = Object.values(Object.groupBy ? Object.groupBy(FEATURED_VOTES, (v) => v.state) : FEATURED_VOTES.reduce((all, v) => ({ ...all, [v.state]: [...(all[v.state] || []), v] }), {}))
    expect(perState).toHaveLength(50)
    expect(perState.every((s) => s.length === 2)).toBe(true)
  })

  it('gives every senator a portrait and their own official contact page', () => {
    for (const v of FEATURED_VOTES) {
      expect(existsSync(resolve(__dirname, `../../public/faces/${v.id}.webp`)), v.name).toBe(true)
      expect(new URL(v.contact).hostname, v.name).toMatch(/\.senate\.gov$/)
    }
  })

  it('stops offering departed senators when the new Congress begins', () => {
    expect(senatorsToWrite(TERM_START - 1)).toHaveLength(100)
    const after = senatorsToWrite(TERM_START)
    const states = new Set(arriving.map((m) => m.code))
    // Ohio and Oklahoma seated their new senators before this vote.
    const replaced = [...states].filter((s) => !['OH', 'OK'].includes(s))
    // One senator who voted is left in each of those states, except Minnesota:
    // its other senator was elected governor.
    for (const s of replaced) expect(after.filter((v) => v.state === s), s).toHaveLength(s === 'MN' ? 0 : 1)
    expect(after.map((v) => v.name)).not.toContain('Marsha Blackburn')
    expect(newSenatorsCopy(TERM_START - 1).title).toBe(`${replaced.length} New Senators Arrive`)
    expect(newSenatorsCopy(TERM_START).body).toMatch(/began January 3, 2027/)
  })

  it('lays out any Senate split without a portrait or a side disappearing', () => {
    for (const [yes, no] of [[71, 27], [51, 47], [50, 50], [98, 0], [0, 98], [95, 2], [3, 96]]) {
      const l = crowdLayout(yes, no)
      expect(l.columns[0] + l.columns[1]).toBeGreaterThanOrEqual(17)
      expect(l.yes.desktop[0]).toBeGreaterThan(0)
      expect(l.no.desktop[1]).toBeGreaterThan(0)
      // Room for the number on both sides, even when it is 0.
      expect(Math.min(...l.columns)).toBeGreaterThanOrEqual(5)
      expect(Boolean(l.rows.yes[0])).toBe(yes > 0)
      expect(Boolean(l.rows.no[0])).toBe(no > 0)
    }
  })
})
