import { getCurrentCongress } from '../../shared/congressCalendar.js'

// What stands at the top of each page of the platform's menu. A new entry needs
// its line here. The menu is clicked through twice: Platform.visit.test.jsx does
// it in every test run, and test/e2e/platform.spec.ts in a real browser.
export const TITLES = {
  '/my-representative': 'Find Your Representatives',
  '/all': 'Members Of Congress',
  '/bills': 'Bills In Congress',
  '/this-week': 'This Week On The Floor',
  '/ask-your-ai': 'Ask Your AI About Congress',
  '/map': 'Congressional District Map',
  '/compare': 'Compare Campaign Funding',
  '/chamber': 'The Senate Chamber',
  '/shutdown-tracker': 'Government Shutdown Tracker',
  '/incoming-congress': 'Who’s Joining Congress?',
  '/ai-congress': 'AI Congress',
  '/how-it-works': 'How BallotWatch Works',
  '/government': 'Who Runs The Government',
  '/glossary': 'Congress, Explained In Plain English',
  '/blog': 'Blog',
  '/developers': 'Build With Congressional Data',
}

// Pages that only another page links to: where one starts, and then what is pressed, where it leads and what stands there.
export const BEHIND = [
  ['/developers', [[/^Get your API key$/, '/developers/keys', 'API Keys'], [/^View usage$/, '/developers/usage', 'API Usage']]],
  ['/developers', [[/^Read the docs$/, '/developers/docs', 'API Reference']]],
  ['/chamber', [[/^House$/, `/chamber/${getCurrentCongress()}/house`, 'The House Chamber']]],
  ['/chamber', [[/^Methodology and data sources$/, '/chamber/methodology', 'Chamber Methodology']]],
  ['/all', [[/^list of everyone with a recorded vote$/, '/members', 'Members of Congress']]],
  ['/blog', [[/^How a Bill Becomes Law in 2026/, '/blog/how-a-bill-becomes-law-2026', 'How a Bill Becomes Law in 2026']]],
  ['/incoming-congress', [[/^Barry Moore$/, '/incoming-congress/barry-moore', 'Barry Moore']]],
]

// Pages of one member, bill, vote and so on: the route in src/App.jsx, and an address of that kind.
export const RECORDS = {
  '/politician/:bioguideId': '/politician/P000197-nancy-pelosi',
  '/politician/:bioguideId/record': '/politician/P000197-nancy-pelosi/record',
  '/bill/:congress/:billType/:number': '/bill/119/hr/1',
  '/vote/:congress/:chamber/:session/:roll': '/vote/119/senate/2/305',
  '/blog/:slug': '/blog/how-a-bill-becomes-law-2026',
  '/incoming-congress/:slug': '/incoming-congress/barry-moore',
  '/committee/:code': '/committee/HSAP',
  '/ai-congress/:sessionId': '/ai-congress/1',
  '/methodology/:slug': '/methodology/corrections',
  '/chamber/:congress': '/chamber/118',
  '/chamber/:congress/house': '/chamber/118/house',
  '/chamber/:congress/desk/:deskId': '/chamber/118/desk/5',
  '/chamber/desk/:deskId': '/chamber/desk/5',
  '/chamber/moment/:momentSlug': '/chamber/moment/some-day',
}

// Pages the menu leaves out, and where a signed-in reader finds each one instead.
export const IN_THE_FOOTER = ['/about', '/contact', '/privacy', '/terms', '/data-sources', '/methodology', '/open', '/developers/docs']

// Every page where the menu has to stand. The page of a committee has a switch of its own in App.jsx.
export const EVERY_PAGE = [...new Set([
  ...Object.keys(TITLES), ...IN_THE_FOOTER, ...BEHIND.flatMap(([, steps]) => steps.map(([, to]) => to)), '/find-my-representative',
  ...Object.values(RECORDS).filter((path) => !path.startsWith('/committee/')),
])]
