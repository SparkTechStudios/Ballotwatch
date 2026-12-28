import { senateRows } from './senate120.js'
import { houseRows, leavingHouse } from './house120.js'
import { memberIds } from './memberIds120.js'
import { termStarted } from './newCongress.js'
import { toStateName } from '../utils/states.js'
import { nameWords } from '../../shared/memberNames.js'
import { memberPath } from '../../shared/memberSlug.js'

export const directory = '/incoming-congress'
// The day somebody last compared these lists with the official ones (the first House and the first Senate source below).
const CHECKED = 'We last checked these lists against the official House and Senate lists on December 28, 2026.'
// The page changes by itself when the new Congress begins, for the server and the browser alike.
export const transitionMeta = (started = termStarted()) => (started ? {
  title: 'New Members of the 120th Congress and Who Left',
  description: 'Find the new senators and House members of the 120th Congress by name or state. See who left each chamber after the 2026 elections.',
  h1: 'Who’s New in Congress?',
  lede: 'The 120th Congress began January 3, 2027. ' + CHECKED,
} : {
  title: 'Incoming and Departing Members of the 120th Congress',
  description: 'Find new senators and House members from the 2026 elections. See who is leaving each chamber and which seats are still open.',
  h1: 'Who’s Joining Congress?',
  lede: 'The 120th Congress begins January 3, 2027. ' + CHECKED,
})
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
    name, code, prior, bio, slug, id: memberIds[code], portrait: senate ? portrait(name) : null, path: directory + '/' + slug,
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
  // Two of them are still senators when the new Congress begins: their terms run on until they take office as governors.
  { title: 'Leaving the Senate', after: { title: 'Left or Leaving the Senate', note: 'Alan Armstrong left office on November 30 and Jon Husted on December 15. Amy Klobuchar and Marsha Blackburn were elected governor and leave the Senate in January, when they take that office.' }, note: 'Alan Armstrong left office on November 30 and Jon Husted on December 15. The list includes senators elected governor whose successors were pending.', rows: [
    ...senators.map(m => ({ name: m.prior, seat: m.seat })),
    { name: 'Amy Klobuchar', seat: 'Minnesota' }, { name: 'Marsha Blackburn', seat: 'Tennessee' },
  ].map(row => ({ ...row, portrait: portrait(row.name) })).sort(bySeat) },
  { title: 'Leaving the House', after: { title: 'Left the House' }, note: 'Districts reflect outgoing seats. Boundaries can change between elections.', rows: leavingHouse.map(([code, name]) => ({
    name, seat: seatLabel(code), status: moving.has(name) ? 'Moving to the Senate' : '',
  })).sort(bySeat) },
]
// A section keeps its first title as its address, so a saved link to it goes on working.
export const sections = (started) => groups.map((g) => ({ ...g, ...(started && g.after), id: g.title.replaceAll(' ', '-') }))

const SINCE = { 'Already serving': 'Took office in 2026', 'Moving to the Senate': 'Moved to the Senate' }
export const statusOf = ({ status }, started) => (status === 'Elected in 2026' ? '' : (started && SINCE[status]) || status)
export function detail(row, started) {
  return [row.seat, row.party, statusOf(row, started)].filter(Boolean).join(' · ')
}

// The public page of each new member our database has, by slug. It has a member from their first recorded vote on.
// A senator without an id is the one senator from that state with that last name.
export async function memberPages(client) {
  const people = [...senators, ...representatives]
  const ids = people.map((m) => m.id).filter(Boolean)
  const { data, error } = await client.from('politicians').select('id, name, chamber, state').or(`chamber.eq.senate,id.in.(${ids.join(',')})`)
  if (error) throw new Error(error.message)
  const lastName = ({ name }) => nameWords(name).at(-1)
  const isHere = (m) => (row) => (m.id ? row.id === m.id : row.chamber === 'senate' && row.state === m.code && lastName(row) === lastName(m))
  return new Map(people.map((m) => [m.slug, data.find(isHere(m))]).filter(([, row]) => row).map(([slug, row]) => [slug, memberPath(row.id, row.name)]))
}
