import { senateRows } from './senate120.js'
import { houseRows, leavingHouse } from './house120.js'
import { toStateName } from '../utils/states.js'

export const directory = '/incoming-congress'
export const transitionMeta = {
  title: 'Incoming and Departing Members of the 120th Congress',
  description: 'Find new senators and House members from the 2026 elections. See who is leaving each chamber and which seats are still open.',
  h1: 'Who’s Joining Congress?',
  lede: 'The 120th Congress begins January 3, 2027. This snapshot covers the 2026 elections as of December 17, 2026.',
}
export const sources = [
  ['Senate election list', 'https://employment.senate.gov/2026-senators-elect-resume-collection/'],
  ['Senate roster', 'https://www.senate.gov/legislative/LIS_MEMBER/cvc_member_data.xml'],
  ['Ohio Senate history', 'https://www.senate.gov/states/OH/senators.htm'],
  ['Oklahoma Senate history', 'https://www.senate.gov/states/OK/senators.htm'],
  ['South Carolina Senate history', 'https://www.senate.gov/states/SC/senators.htm'],
  ['House election list', 'https://clerk.house.gov/xml/lists/unofficial-120-member-elect-data.xml'],
  ['House Clerk roster', 'https://clerk.house.gov/xml/lists/MemberData.xml'],
  ['Freshman guide', 'https://congress120.com/'],
  ['New member list', 'https://en.wikipedia.org/wiki/List_of_new_members_of_the_120th_United_States_Congress'],
  ['120th Congress roster', 'https://en.wikipedia.org/wiki/120th_United_States_Congress'],
  ['Louisiana runoffs', 'https://apnews.com/article/48eccf29506ea83e797ca5790827858b'],
]
function seatLabel(code) {
  const state = toStateName(code.slice(0, 2))
  if (code.length === 2) return state
  return state + (code.slice(2) === '0' ? ' at large' : ' District ' + code.slice(2))
}
function portrait(name) {
  return '/senate-120/' + name.toLowerCase().replaceAll(' ', '-') + '.jpg'
}
function member([code, name, party, prior, bio]) {
  const senate = code.length === 2
  const slug = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '')
  return {
    name, code, prior, bio, slug, portrait: senate ? portrait(name) : null, path: directory + '/' + slug,
    seat: seatLabel(code),
    office: senate ? 'Senator' : ['DC0', 'GU0', 'VI0'].includes(code) ? 'Delegate' : 'Representative',
    party: party === 'D' ? 'Democrat' : 'Republican',
    status: ['OH', 'OK', 'OK1', 'CA14'].includes(code) ? 'Already serving' : 'Elected in 2026',
  }
}
const bySeat = (a, b) => a.seat.localeCompare(b.seat, 'en', { numeric: true })
export const senators = senateRows.map(member).sort(bySeat)
export const representatives = houseRows.map(member).sort(bySeat)
const moving = new Set(senators.map(m => m.name))
export const groups = [
  { title: 'New Senators', rows: senators },
  { title: 'New House Members', note: 'Louisiana’s 5th and 6th Districts were decided in runoffs on December 12.', rows: representatives },
  { title: 'Leaving the Senate', note: 'Alan Armstrong left office on November 30 and Jon Husted on December 15. The list includes senators elected governor whose successors were pending.', rows: [
    ...senators.map(m => ({ name: m.prior, seat: m.seat })),
    { name: 'Amy Klobuchar', seat: 'Minnesota' }, { name: 'Marsha Blackburn', seat: 'Tennessee' },
  ].map(row => ({ ...row, portrait: portrait(row.name) })).sort(bySeat) },
  { title: 'Leaving the House', note: 'Districts reflect outgoing seats. Boundaries can change between elections.', rows: leavingHouse.map(([code, name]) => ({
    name, seat: seatLabel(code), status: moving.has(name) ? 'Moving to the Senate' : '',
  })).sort(bySeat) },
]
export function detail(row) {
  return [row.seat, row.party, row.status === 'Elected in 2026' ? '' : row.status].filter(Boolean).join(' · ')
}
