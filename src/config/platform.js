import { SHOW_BILL_ALERTS, SHOW_BRIEFINGS, SHOW_CHAMBER } from './features'

// The menu of the platform: what a signed-in reader finds on every page
// (src/components/PlatformNav.jsx). It is a list of its own, apart from the
// landing page's few links. On October 6, 2026 the two were one: the founder
// asked for a quieter landing page, and every signed-in reader lost the way to
// members, bills, the map and the rest until the end of December.
//
// Every feature belongs here. test/components/Platform.reach.test.jsx compares
// this menu with the routes in src/App.jsx and fails when a page cannot be
// reached. Take an entry out only when the founder asks for it in his own words.

// The five main pages. On a phone they are the tabs at the bottom, where `tab`
// is the shorter word. `also` lists the pages that belong under an entry.
export const PLATFORM_MAIN = [
  { to: '/my-representative', label: 'My reps', icon: 'reps', also: /^\/find-my-representative/i },
  { to: '/all', label: 'Members of Congress', tab: 'Members', icon: 'members', also: /^\/(politician|member|members)(\/|$)/i },
  { to: '/bills', label: 'Bills', icon: 'bills', also: /^\/(bill|committee)\//i },
  { to: '/this-week', label: 'This week', icon: 'week', also: /^\/vote\//i },
  { to: '/ask-your-ai', label: 'Ask your AI', tab: 'Ask AI', icon: 'ask' },
]

export const PLATFORM_GROUPS = [
  {
    title: 'Explore',
    links: [
      { to: '/map', label: 'District map' },
      { to: '/compare', label: 'Campaign funding' },
      SHOW_CHAMBER && { to: '/chamber', label: 'Senate chamber' },
      { to: '/shutdown-tracker', label: 'Shutdown tracker' },
      { to: '/incoming-congress', label: 'The new Congress' },
      { to: '/ai-congress', label: 'AI Congress' },
      SHOW_BILL_ALERTS && { to: '/alerts', label: 'Bill alerts' },
      SHOW_BRIEFINGS && { to: '/briefings', label: 'Briefings' },
    ].filter(Boolean),
  },
  {
    title: 'Learn',
    links: [
      { to: '/how-it-works', label: 'How it works', also: /^\/(methodology|data-sources)(\/|$)/i },
      { to: '/government', label: 'The government' },
      { to: '/glossary', label: 'Glossary' },
      { to: '/blog', label: 'Blog' },
      { to: '/developers', label: 'For developers', also: /^\/open\/?$/i },
    ],
  },
]

/** Every link of the menu, in order. */
export const PLATFORM_LINKS = [...PLATFORM_MAIN, ...PLATFORM_GROUPS.flatMap((group) => group.links)]

// The routes take /all, /ALL/ and /%61ll for the same page, so the menu does too.
function plain(pathname) {
  let path = pathname
  try { path = decodeURI(pathname) } catch { /* Not an address the routes can read either. */ }
  return path.toLowerCase().replace(/\/+$/, '')
}

/** 'page' on the entry's own page, 'true' on one that belongs to it. What aria-current says. */
export function isHere(link, pathname) {
  const path = plain(pathname)
  if (path === link.to) return 'page'
  return path.startsWith(`${link.to}/`) || link.also?.test(path) ? 'true' : undefined
}
