import { matchRoutes } from 'react-router-dom'

// Pages that exist once per member, bill or vote. Vercel gets this pattern next
// to the page's own address, so thousands of pages can be read as a few kinds.
// Two chamber pages are listed only so /chamber/:congress does not take them.
// test/components/Measurement.test.jsx compares the list with src/App.jsx.
const KINDS = [
  '/politician/:bioguideId',
  '/politician/:bioguideId/record',
  '/bill/:congress/:billType/:number',
  '/vote/:congress/:chamber/:session/:roll',
  '/incoming-congress/:slug',
  '/committee/:code',
  '/methodology/:slug',
  '/blog/:slug',
  '/ai-congress/:sessionId',
  '/chamber/house',
  '/chamber/methodology',
  '/chamber/moment/:momentSlug',
  '/chamber/desk/:deskId',
  '/chamber/:congress',
  '/chamber/:congress/house',
  '/chamber/:congress/desk/:deskId',
].map((path) => ({ path }))

/** The kind of page an address is: /bill/119/hr/1 is /bill/[congress]/[billType]/[number]. */
export function pageKind(pathname) {
  const match = matchRoutes(KINDS, pathname)
  return match ? match[0].route.path.replace(/:(\w+)/g, '[$1]') : pathname
}

// What each part of such an address looks like on this site.
const NUMBER = /^\d+$/
const WORDS = /^[a-z]+(-[a-z0-9]+)*$/
const LOOKS_LIKE = {
  bioguideId: /^[a-z]\d{6}(-[a-z-]+)?$/i,
  congress: NUMBER, session: NUMBER, roll: NUMBER, number: NUMBER, deskId: NUMBER,
  chamber: /^(house|senate)$/i,
  billType: /^[a-z]{1,7}$/i,
  code: /^[a-z]{4}\d{0,2}$/i,
  slug: WORDS, momentSlug: WORDS,
  sessionId: /^[\da-f-]{36}$/i,
}

/**
 * The address a page is counted under. An address with a part that looks like
 * nothing on this site was written by whoever made the link, so only the kind
 * of page is counted.
 */
export function countedPath(pathname) {
  const match = matchRoutes(KINDS, pathname)
  return Object.entries(match?.[0].params || {}).every(([name, value]) => LOOKS_LIKE[name]?.test(value)) ? pathname : pageKind(pathname)
}
