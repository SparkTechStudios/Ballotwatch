import { describe, expect, it } from 'vitest'
import { billStanding, lastActionStatus } from '../../shared/billStanding'

const step = (text, actionCode = null) => ({ text, actionCode })
const standing = (type, actions, given = {}) =>
  billStanding({ type, lastAction: actions[0]?.text, countInBill: actions.length, actions, count: actions.length, isEnrolled: false, isOver: false, ...given })
const says = (status, next = null) => ({ status, next })

const house = step('Passed/agreed to in House: On motion to suspend the rules and pass the bill, as amended Agreed to by voice vote.', '8000')
const senate = step('Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.', '17000')
const changed = step('Passed/agreed to in Senate: Passed Senate with an amendment by Unanimous Consent.', '17000')

// The iPhone app has the same cases (BillDetailTests.swift), and the same rules.
describe('where a bill stands, by its official steps', () => {
  it('goes on from the first chamber while a committee of the second has it', () => {
    const received = step('Received in the Senate and Read twice and referred to the Committee on Energy and Natural Resources.')
    expect(standing('hr', [received, house, step('Introduced in House', '1000')])).toEqual(says('passedHouse', 'Senate'))
    expect(standing('sres', [senate])).toEqual(says('passedSenate'))
    // The House agreed to the rule for the debate on H.R. 4366, not to the bill.
    expect(standing('hr', [step('Rule H. Res. 988 passed House.', 'H1L220'), step('Placed on the Union Calendar, Calendar No. 385.')])).toEqual(says('progress'))
  })

  it('names nobody who has voted already', () => {
    const no = step('Failed of passage/not agreed to in House: On motion to suspend the rules and pass the bill Failed by the Yeas and Nays.', '9000')
    const disagreed = step('Resolving differences -- House actions: On motion that the House suspend the rules and agree to the Senate amendment Failed.', '19500')
    expect(standing('hr', [changed, house])).toEqual(says('passedSenate', 'House')) // H.R. 9600 came back with changes
    expect(standing('hr', [disagreed, changed, house])).toEqual(says('passedSenate')) // H.R. 4931
    expect(standing('hconres', [senate, house])).toEqual(says('passedSenate')) // both, before the text of both is there
    expect(standing('hconres', [senate, house], { isEnrolled: true })).toEqual(says('both'))
    expect(standing('s', [step('On motion to suspend the rules and pass the bill Failed by the Yeas and Nays: (2/3 required): 264 - 133 (Roll no. 72).', 'H37300'), no, senate])).toEqual(says('passedSenate')) // S. 2503
    expect(standing('hconres', [step('Failed of passage in Senate by Yea-Nay Vote. 49 - 50.'), house])).toEqual(says('failed')) // H. Con. Res. 89
    expect(standing('sjres', [step('Message received in Senate: Returned to the Senate pursuant to the provisions of H.Res. 212.'), senate])).toEqual(says('passedSenate')) // S.J. Res. 3
  })

  it('knows a law by any of its steps, and a veto until then', () => {
    // H.R. 1043: a committee filed its report after the President had signed the bill.
    const report = step('By Senator Lee from Committee on Energy and Natural Resources filed written report. Report No. 119-109.', '14900')
    expect(standing('hr', [report, step('Became Public Law No: 119-68.', '36000'), senate, house], { isEnrolled: true })).toEqual(says('law'))
    expect(standing('hr', [step('Became Private Law No: 119-1.', '41000')])).toEqual(says('law'))
    const vetoed = [step('Vetoed by President.', '31000'), step('Presented to President.', '28000'), senate, house]
    expect(standing('hr', [step('The Chair directed the Clerk to notify the Senate of the action of the House.'), ...vetoed], { isEnrolled: true })).toEqual(says('vetoed'))
    expect(standing('hr', vetoed.slice(1), { isEnrolled: true })).toEqual(says('both', 'President'))
    expect(standing('hr', vetoed.slice(1), { isEnrolled: true, lastAction: 'Vetoed by President.', countInBill: 9 })).toEqual(says('vetoed'))
  })

  it('names nobody when a step can be missing, or when the Congress is over', () => {
    expect(standing('hr', [], { countInBill: 9, lastAction: 'Presented to President.' })).toEqual(says('both'))
    expect(standing('hr', [senate, house], { count: 9, countInBill: 9, isEnrolled: true })).toEqual(says('both'))
    // The last action is there, and its step is still to come.
    expect(standing('hr', [house], { lastAction: 'Message on Senate action sent to the House.' })).toEqual(says('passedHouse'))
    expect(standing('hr', [house], { isOver: true })).toEqual(says('passedHouse')) // H.R. 2 of the 118th Congress
    // The record had this step at H.R. 2280 for some days, by mistake. The bill never left its committee.
    expect(standing('hr', [step('Presented to President.', '28000'), step('Referred to the Committee on Science, Space, and Technology.', 'H11100')])).toEqual(says('both'))
  })

  // Real bills, with one of the two answers from days before.
  it('goes by the newer answer when the bill and its steps are not of the same moment', () => {
    // S. 4668: these words stand at October 5 and at December 21. The House passed it, and the Senate agreed, between them.
    const message = step('Message on Senate action sent to the House.')
    expect(standing('s', [message, senate], { countInBill: 9 })).toEqual(says('passedSenate'))
    // H.R. 706: the House passed it a day after somebody had asked for a quorum.
    const objected = step('At the conclusion of debate, the chair put the question on the motion to suspend the rules. Mr. Green (TN) objected to the vote on the grounds that a quorum was not present. Further proceedings on the motion were postponed.', 'H37210')
    expect(standing('hr', [house, objected], { lastAction: objected.text, countInBill: 1 })).toEqual(says('passedHouse'))
    expect(standing('hr', [objected])).toEqual(says('progress'))
    // H. Res. 580 failed on July 15 and passed on July 16. Not all of its steps came.
    const passed = step('Passed/agreed to in House: On agreeing to the resolution Agreed to by recorded vote: 217 - 212 (Roll no. 198).', '8000')
    expect(standing('hres', [passed], { lastAction: 'Failed of passage/not agreed to in House On agreeing to the resolution Failed by recorded vote: 196 - 223 (Roll no. 195).', countInBill: 9, count: 16 })).toEqual(says('passedHouse'))
  })

  it('says no more than that a report was filed, until it knows the steps before', () => {
    const report = step('By Senator Cotton from Select Committee on Intelligence filed written report. Report No. 119-51. Minority views filed.')
    expect(standing('s', [], { countInBill: 9, lastAction: report.text })).toEqual(says('reportFiled'))
    expect(standing('s', [report], { count: 9, countInBill: 9 })).toEqual(says('reportFiled'))
    expect(standing('s', [report, step('Introduced in Senate', '10000')])).toEqual(says('progress')) // S. 2342
  })

  it('lets a committee have a bill until it is done with it', () => {
    const referred = step('Referred to the House Committee on Appropriations.', 'H11100')
    const reported = step('Committee on Small Business and Entrepreneurship. Reported by Senator Ernst.', '14000')
    // S. 1555 is on the calendar, and its committee held another hearing. S. Res. 65 was written by one and sent to another.
    expect(standing('s', [step('Committee on Small Business and Entrepreneurship. Hearings held.'), reported, referred])).toEqual(says('progress'))
    expect(standing('sres', [referred, reported])).toEqual(says('committee'))
    expect(standing('sres', [reported], { lastAction: referred.text, countInBill: 9 })).toEqual(says('committee'))
    // One committee has reported H.R. 3168, and in July another one ordered it to be reported.
    const ordered = step('Ordered to be Reported in the Nature of a Substitute (Amended) by Voice Vote.')
    expect(standing('hr', [ordered, reported, ordered, referred])).toEqual(says('committee'))
  })
})

// Real last actions of December 2026.
describe('lastActionStatus', () => {
  it.each([
    ['Became Private Law No: 119-1.', 'law'],
    ['Presented to President.', 'both'],
    ['Pursuant to the provisions of H. Res. 294, H. Res. 293 is considered passed House.', 'passedHouse'],
    ['Rule H. Res. 988 passed House.', 'progress'],
    ['Referred to the House Committee on Appropriations.', 'committee'],
    // S. 1602. The thirty days were over in June, and no step says so.
    ['Referred sequentially to the Committee on Commerce, Science, and Transportation, for 30 calendar days, and if not reported by that day, the Committee be discharged from further consideration thereof, and the bill be placed on the calendar.', 'progress'],
    ['Ordered to be Reported in the Nature of a Substitute (Amended) by Voice Vote.', 'committee'],
    ['Committee on the Judiciary. Ordered to be reported without amendment favorably.', 'committee'],
    ['Subcommittee on Energy and Mineral Resources Discharged', 'committee'],
    ['Motion to discharge Senate Committee on Foreign Relations rejected by Yea-Nay Vote. 47 - 53.', 'committee'],
    ['Rules Committee Resolution H. Res. 1377 Reported to House. Rule provides for consideration of H.R. 1181 and H.R. 9022.', 'progress'],
    ['By Senator Cotton from Select Committee on Intelligence filed written report. Report No. 119-51. Minority views filed.', 'reportFiled'],
    ['Reported by the Committee on Transportation and Infrastructure. H. Rept. 119-320.', 'progress'],
    ['Supplemental report filed by the Committee on Small Business, H. Rept. 119-716, Part II.', 'reportFiled'],
    ['Senate Committee on Environment and Public Works discharged by Unanimous Consent.', 'progress'],
    ['Introduced in House', 'introduced'],
    ['Placed on the Union Calendar, Calendar No. 581.', 'progress'],
    [null, 'progress'],
  ])('%s: %s', (text, status) => expect(lastActionStatus(text)).toBe(status))
})
