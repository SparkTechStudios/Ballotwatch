// Names of members of Congress as people type them: without accents, with a
// title, with the short form of a first name. For the MCP server
// (api/_lib/roster.js) and the searches on the website.

const TITLES = new Set([
  'sen', 'senator', 'rep', 'representative', 'congressman', 'congresswoman', 'congressmember', 'congressperson',
  'delegate', 'del', 'rescom', 'speaker', 'leader', 'whip', 'chair', 'chairman', 'chairwoman', 'mr', 'mrs', 'ms', 'dr', 'hon', 'the',
])
const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv'])
// A title that says which chamber the person means.
const TITLE_CHAMBER = {
  __proto__: null,
  sen: 'senate', senator: 'senate',
  rep: 'house', representative: 'house', congressman: 'house', congresswoman: 'house', congressmember: 'house', congressperson: 'house',
  delegate: 'house', del: 'house', rescom: 'house', speaker: 'house', // "Rescom." is on the bills of Puerto Rico's member
}

// Given names people use interchangeably. The record stores whichever form
// the member uses ("Bernie Sanders" but "Charles Schumer"), so a search has to
// accept both.
const NICKNAME_GROUPS = [
  ['charles', 'chuck', 'charlie'], ['bernard', 'bernie'], ['william', 'bill', 'billy', 'will'], ['robert', 'bob', 'bobby', 'rob'],
  ['richard', 'rick', 'dick', 'rich'], ['james', 'jim', 'jimmy', 'jamie'], ['joseph', 'joe', 'joey'], ['thomas', 'tom', 'tommy'],
  ['michael', 'mike'], ['edward', 'ed', 'eddie', 'ted'], ['theodore', 'ted', 'teddy'], ['elizabeth', 'liz', 'beth', 'betsy'],
  ['katherine', 'catherine', 'kathy', 'cathy', 'kate', 'katie'], ['margaret', 'maggie', 'peggy'], ['patricia', 'pat', 'patty'],
  ['patrick', 'pat'], ['christopher', 'chris'], ['christine', 'chris', 'chrissy'], ['daniel', 'dan', 'danny'], ['donald', 'don'],
  ['david', 'dave'], ['stephen', 'steven', 'steve'], ['timothy', 'tim'], ['anthony', 'tony'], ['gregory', 'greg'], ['jeffrey', 'jeff'],
  ['kenneth', 'ken'], ['lawrence', 'larry'], ['matthew', 'matt'], ['nicholas', 'nick'], ['peter', 'pete'], ['raymond', 'ray'],
  ['ronald', 'ron'], ['samuel', 'sam'], ['andrew', 'andy', 'drew'], ['benjamin', 'ben'], ['gerald', 'gerry', 'jerry'],
  ['jerrold', 'jerry'], ['john', 'jack', 'johnny'], ['jonathan', 'jon'], ['alexander', 'alex'], ['alexandria', 'alex'],
  ['abigail', 'abby'], ['deborah', 'debbie', 'deb'], ['susan', 'sue', 'susie'], ['suzanne', 'sue'], ['cynthia', 'cindy'],
  ['mitchell', 'mitch'], ['douglas', 'doug'], ['frederick', 'fred'], ['henry', 'hank'], ['harold', 'hal'], ['vincent', 'vince'],
  ['zachary', 'zach'], ['nathaniel', 'nathan', 'nate'], ['jacob', 'jake'], ['joshua', 'josh'], ['philip', 'phil'], ['russell', 'russ'],
  ['louis', 'lou'], ['leonard', 'len', 'lenny'], ['eugene', 'gene'], ['albert', 'al'], ['alan', 'al'], ['victoria', 'vicky'],
  ['rebecca', 'becca', 'becky'], ['jennifer', 'jen', 'jenny'], ['kimberly', 'kim'], ['pamela', 'pam'], ['sandra', 'sandy'],
  ['teresa', 'terri', 'terry'], ['barbara', 'barb'], ['marcus', 'marc'], ['randall', 'randy'], ['rodney', 'rod'],
  ['bradley', 'brad'], ['clifford', 'cliff'], ['dennis', 'denny'], ['wesley', 'wes'], ['maxwell', 'max'], ['valerie', 'val'],
  ['earl', 'buddy'], ['jesus', 'chuy'],
]
const NICKNAMES = new Map()
for (const group of NICKNAME_GROUPS) {
  for (const name of group) NICKNAMES.set(name, new Set([...(NICKNAMES.get(name) || []), ...group]))
}

export function nameTokens(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['‘’`.]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean)
}

export function sameGivenName(a, b) {
  return a === b || Boolean(NICKNAMES.get(a)?.has(b))
}

// "Nydia M. Velázquez" → "nydia m velazquez", to look for a part of a name.
export const plainName = (text) => nameTokens(text).join(' ')

// The words of a member's name, without "Jr.". The last one is their last name, or its end.
export const nameWords = (name) => nameTokens(name).filter((word) => !SUFFIXES.has(word))

// "Jr.", "Sr." or "III".
export const isSuffix = (word) => SUFFIXES.has(nameTokens(word)[0])

// "Robert F. Kennedy Sr." and "KENNEDY, ROBERT F JR" are two people. A name without one of these can be either.
export const suffixOf = (name) => nameTokens(name).find((word) => SUFFIXES.has(word))
export function haveOtherSuffix(one, other) {
  const [first, second] = [one, other].map(suffixOf)
  return Boolean(first && second && first !== second)
}

// A name as people read it. Congress.gov writes "Bean, Aaron", "King, Angus S., Jr.", "Weber, Randy K. Sr." and, on the
// member's own page, "Randy K. Weber, Sr.".
export function readingName(name) {
  const [last, ...others] = String(name || '').split(',').map((part) => part.trim())
  const rest = others.join(' ').split(/\s+/).filter(Boolean)
  return [...rest.filter((word) => !isSuffix(word)), last, ...rest.filter(isSuffix)].filter(Boolean).join(' ')
}

// What a person typed: the name words, and the chamber a title implies ("Rep.", "Senator").
export function readName(text) {
  const words = nameWords(text)
  return { tokens: words.filter((word) => !TITLES.has(word)), chamber: words.map((word) => TITLE_CHAMBER[word]).find(Boolean) ?? null }
}
