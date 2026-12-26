import { describe, it, expect } from 'vitest'
import {
  deriveLegislativeStage,
  stageToLabel,
  classifyLatestAction,
  isInCommittee,
} from '../../shared/legislativeStage'

describe('deriveLegislativeStage', () => {
  // Table-driven coverage of all 10 stages × multiple patterns each.
  const cases = [
    // enacted
    ['Became Public Law No: 119-12', 'enacted'],
    ['Became Private Law No: 119-1.', 'enacted'],
    ['Signed by President.', 'enacted'],

    // passed_both
    ['Presented to President.', 'passed_both'],
    ['Passed House. Passed Senate.', 'passed_both'],
    ['Passed Senate without amendment. Passed House.', 'passed_both'],

    // passed_one
    ['Passed House by Yea-Nay vote: 218 - 210.', 'passed_one'],
    ['Passed Senate by Unanimous Consent.', 'passed_one'],
    ['Agreed to in the House by voice vote.', 'passed_one'],
    ['Agreed to in Senate.', 'passed_one'],

    // floor
    ['Motion to proceed agreed to in Senate.', 'floor'],
    ['Placed on the Calendar No. 12.', 'floor'],
    ['Motion to recommit offered.', 'floor'],
    ['Cloture motion presented in Senate.', 'floor'],
    // H.R. 4366 and S.J. Res. 98 in December 2026: something passed, but not the bill.
    ['Rule H. Res. 988 passed House.', 'floor'],
    ['Point of order that the measure is not entitled to expedited procedures under 50 U.S.C. 1546(a) raised against the measure agreed to in Senate by Yea-Nay Vote. 50 - 50. Record Vote Number: 9.', 'floor'],

    // committee
    ['Reported by Committee on Energy and Commerce. H.R. 1234.', 'committee'],
    ['Ordered to be Reported in the nature of a substitute', 'committee'],
    ['Markup held by Committee on Judiciary.', 'committee'],
    ['Committee consideration began.', 'committee'],

    // subcommittee
    ['Referred to the Subcommittee on Health.', 'subcommittee'],
    ['Subcommittee Hearings held.', 'subcommittee'],

    // referred
    ['Referred to the Committee on Agriculture.', 'referred'],
    ['Referred to the House Committee on Ways and Means.', 'referred'],
    ['Referred to the Senate Committee on Finance.', 'referred'],

    // dead
    ['Pocket Vetoed by President.', 'dead'],
    ['Vetoed by President. Veto message sent to House.', 'dead'],
    ['Failed of passage in the House.', 'dead'],
    ['Motion to table agreed to in House.', 'dead'],
    ['Objected to.', 'dead'],

    // introduced
    ['Introduced in House.', 'introduced'],
    ['Introduced in Senate.', 'introduced'],
    ['Introduced.', 'introduced'],
  ]

  it.each(cases)('classifies %j as %s', (text, expected) => {
    expect(deriveLegislativeStage(text)).toBe(expected)
  })

  it('returns unknown for null / undefined / empty', () => {
    expect(deriveLegislativeStage(null)).toBe('unknown')
    expect(deriveLegislativeStage(undefined)).toBe('unknown')
    expect(deriveLegislativeStage('')).toBe('unknown')
    expect(deriveLegislativeStage('xyzzy gibberish')).toBe('unknown')
  })

  it('matches highest-specificity first (passed_both wins over passed_one)', () => {
    // The patterns ARE order-sensitive — passed_both regex is listed BEFORE
    // passed_one patterns. This test pins that behavior so a refactor can't
    // silently regress it.
    expect(deriveLegislativeStage('Passed House and Passed Senate without amendment.')).toBe('passed_both')
  })
})

// Real last actions of December 2026. The iPhone app has the same list (BillDetailTests.swift).
describe('isInCommittee', () => {
  it.each([
    ['Referred to the House Committee on Appropriations.', true],
    ['Referred sequentially to the Committee on Commerce, Science, and Transportation, and if not reported by that day, the committee is discharged.', true],
    ['Ordered to be Reported in the Nature of a Substitute (Amended) by Voice Vote.', true],
    ['Committee on the Judiciary. Ordered to be reported without amendment favorably.', true],
    ['Subcommittee on Energy and Mineral Resources Discharged', true],
    ['Motion to discharge Senate Committee on Foreign Relations rejected by Yea-Nay Vote. 47 - 53.', true],
    ['Committee on Small Business and Entrepreneurship. Hearings held.', true],
    ['Rules Committee Resolution H. Res. 1377 Reported to House. Rule provides for consideration of H.R. 1181 and H.R. 9022.', false],
    ['By Senator Cotton from Select Committee on Intelligence filed written report. Report No. 119-51. Minority views filed.', false],
    ['Reported by the Committee on Transportation and Infrastructure. H. Rept. 119-320.', false],
    ['Supplemental report filed by the Committee on Small Business, H. Rept. 119-716, Part II.', false],
    ['Senate Committee on Environment and Public Works discharged by Unanimous Consent.', false],
    ['Placed on the Union Calendar, Calendar No. 581.', false],
    [null, false],
  ])('%s: %s', (text, expected) => expect(isInCommittee(text)).toBe(expected))
})

describe('stageToLabel', () => {
  it('returns labels for every stage', () => {
    expect(stageToLabel('introduced')).toEqual({ stage: 'introduced', label: 'Introduced' })
    expect(stageToLabel('referred')).toEqual({ stage: 'referred', label: 'In Committee' })
    expect(stageToLabel('subcommittee')).toEqual({ stage: 'subcommittee', label: 'In Subcommittee' })
    expect(stageToLabel('committee')).toEqual({ stage: 'committee', label: 'Committee Markup' })
    expect(stageToLabel('floor')).toEqual({ stage: 'floor', label: 'Awaiting Floor Vote' })
    expect(stageToLabel('passed_one')).toEqual({ stage: 'passed_one', label: 'Passed One Chamber' })
    expect(stageToLabel('passed_both')).toEqual({ stage: 'passed_both', label: 'Passed Both Chambers' })
    expect(stageToLabel('enacted')).toEqual({ stage: 'enacted', label: 'Became Law' })
    expect(stageToLabel('dead')).toEqual({ stage: 'dead', label: 'Failed / Vetoed' })
    expect(stageToLabel('unknown')).toEqual({ stage: 'unknown', label: 'In Progress' })
  })
})

describe('classifyLatestAction', () => {
  it('combines derive + stageToLabel', () => {
    expect(classifyLatestAction('Became Public Law No: 119-1')).toEqual({
      stage: 'enacted',
      label: 'Became Law',
    })
  })
})
