import { describe, expect, it } from 'vitest'
import { billStanding, lastActionStatus } from '../../shared/billStanding'

const step = (text, actionCode = null) => ({ text, actionCode })
const standing = (type, actions, given = {}) =>
  billStanding({ type, title: 'Any Act', lastAction: actions[0]?.text, countInBill: actions.length, actions, count: actions.length, isEnrolled: false, isOver: false, ...given })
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
    expect(standing('sjres', [step('Papers returned to Senate pursuant to H. Res. 212', 'H1B000'), senate])).toEqual(says('passedSenate')) // the day before
    expect(standing('hr', [step('Senate returned papers to the House.', 'H1B000'), house])).toEqual(says('passedHouse', 'Senate')) // H.R. 3426: the House had asked for them
  })

  it('knows a law by any of its steps, and a veto until then', () => {
    // H.R. 1043: a committee filed its report after the President had signed the bill.
    const report = step('By Senator Lee from Committee on Energy and Natural Resources filed written report. Report No. 119-109.', '14900')
    expect(standing('hr', [report, step('Became Public Law No: 119-68.', '36000'), senate, house], { isEnrolled: true })).toEqual(says('law'))
    expect(standing('hr', [step('Became Private Law No: 119-1.', '41000')])).toEqual(says('law'))
    const vetoed = [step('Vetoed by President.', '31000'), step('Presented to President.', '28000'), senate, house]
    expect(standing('hr', [step('The Chair directed the Clerk to notify the Senate of the action of the House.'), ...vetoed], { isEnrolled: true })).toEqual(says('vetoed'))
    expect(standing('hr', vetoed.slice(1), { isEnrolled: true })).toEqual(says('both', 'President'))
  })

  it('names nobody when the Congress is over, or when the steps do not show both votes', () => {
    expect(standing('hr', [house], { isOver: true })).toEqual(says('passedHouse')) // H.R. 2 of the 118th Congress
    // The record had this step at H.R. 2280 for some days, by mistake. The bill never left its committee.
    const [presented, referred] = [step('Presented to President.', '28000'), step('Referred to the Committee on Science, Space, and Technology.', 'H11100')]
    expect(standing('hr', [presented, referred])).toEqual(says('both'))
    // The states vote on an amendment to the Constitution, not the President. No proposal of the 119th Congress has passed a chamber.
    for (const title of ['A joint resolution proposing amendments to the Constitution of the United States relative to the line item veto.', '.Proposing a balanced budget amendment to the Constitution requiring that each agency and department\'s funding is justified.']) {
      expect(standing('hjres', [senate, house], { title, isEnrolled: true })).toEqual(says('both'))
      expect(standing('hjres', [house], { title })).toEqual(says('passedHouse', 'Senate'))
      expect(standing('hr', [senate, house], { title, isEnrolled: true })).toEqual(says('both', 'President')) // a bill can only ask for one, as H.R. 37
    }
  })

  // Real bills. The page asks for the bill and for its steps, and one answer can be missing, cut off or from days before.
  it.each([
    ['all steps are missing', [], { lastAction: 'Presented to President.', countInBill: 9 }, 'both'],
    ['some are missing', [senate, house], { count: 9, countInBill: 9 }, 'passedSenate'],
    // S. 4668: these words stand at October 5 and at December 21. The House passed it, and the Senate agreed, between them.
    ['the steps are older', [step('Message on Senate action sent to the House.'), senate], { countInBill: 9 }, 'progress'],
    // H. Res. 580 failed on July 15 and passed on July 16.
    ['the bill is older', [house, step('Failed of passage/not agreed to in House', '9000')], { lastAction: 'Failed of passage/not agreed to in House', countInBill: 1 }, 'progress'],
    // H.R. 7640 is on the calendar.
    ['the bill is older', [step('Placed on the Union Calendar, Calendar No. 465.')], { lastAction: 'Ordered to be Reported (Amended) by the Yeas and Nays: 22 - 11.', count: 8, countInBill: 5 }, 'progress'],
    // H.R. 2280, after Congress had taken back the wrong step.
    ['a step was taken back', [step('Presented to President.'), step('Referred to the Committee on Science, Space, and Technology.')], { lastAction: 'Referred to the Committee on Science, Space, and Technology.', countInBill: 1 }, 'committee'],
    ['the last action has no step yet', [house], { lastAction: 'Message on Senate action sent to the House.' }, 'progress'],
  ])('goes by the last action alone when %s', (_, actions, given, status) => {
    expect(standing('hr', actions, { isEnrolled: true, ...given })).toEqual(says(status))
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
