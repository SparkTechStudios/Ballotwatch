import { getCurrentCongress } from '../../shared/congressCalendar.js'
import { termStarted } from '../../src/data/newCongress.js'
import { transitionMeta } from '../../src/data/transition.js'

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
  '/incoming-congress': transitionMeta().h1,
  '/ai-congress': 'AI Congress',
  '/how-it-works': 'How BallotWatch Works',
  '/government': 'Who Runs The Government',
  '/glossary': 'Congress, Explained In Plain English',
  '/blog': 'Blog',
  '/developers': 'Build With Congressional Data',
}

// The words of the menu's entries, and the shorter ones of the tabs and the rail. A link nobody can read is no way in.
export const LABELS = {
  '/my-representative': 'My reps', '/all': 'Members of Congress', '/bills': 'Bills', '/this-week': 'This week', '/ask-your-ai': 'Ask your AI',
  '/map': 'District map', '/compare': 'Campaign funding', '/chamber': 'Senate chamber', '/shutdown-tracker': 'Shutdown tracker',
  '/incoming-congress': 'The new Congress', '/ai-congress': 'AI Congress',
  '/how-it-works': 'How it works', '/government': 'The government', '/glossary': 'Glossary', '/blog': 'Blog', '/developers': 'For developers',
}
export const TABS = { '/my-representative': 'My reps', '/all': 'Members', '/bills': 'Bills', '/this-week': 'This week', '/ask-your-ai': 'Ask AI' }

// Pages that only another page links to: where one starts, and then what is pressed, where it leads and what stands there.
export const BEHIND = [
  ['/my-representative', [[/^Look up a ZIP code or another address$/, '/find-my-representative', 'Find Your Representatives']]],
  ['/developers', [[/^Get your API key$/, '/developers/keys', 'API Keys'], [/^View usage$/, '/developers/usage', 'API Usage']]],
  ['/developers', [[/^Read the docs$/, '/developers/docs', 'API Reference']]],
  ['/chamber', [[/^House$/, `/chamber/${getCurrentCongress()}/house`, 'The House Chamber']]],
  ['/chamber', [[/^Methodology and data sources$/, '/chamber/methodology', 'Chamber Methodology']]],
  ['/all', [[/^list of everyone with a recorded vote$/, '/members', 'Members of Congress']]],
  ['/blog', [[/^How a Bill Becomes Law in 2026/, '/blog/how-a-bill-becomes-law-2026', 'How a Bill Becomes Law in 2026']]],
  // From the day the new Congress begins, a name leads to the member's own page instead (IncomingCongress.test.jsx).
  ...(termStarted() ? [] : [['/incoming-congress', [[/^Barry Moore$/, '/incoming-congress/barry-moore', 'Barry Moore']]]]),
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

// Pages the menu leaves out. A visitor has them in the footer, a signed-in reader under the profile picture.
const FOOTER_TITLES = {
  '/about': 'An Open, Nonpartisan Record Of Congress', '/contact': 'How To Reach Us', '/privacy': 'Privacy Notice', '/terms': 'Terms Of Use',
  '/data-sources': 'How We Get Our Data', '/methodology': 'How Each Number Is Made',
  '/open': 'Congressional Records You Can Download, Inspect And Reuse', '/developers/docs': 'API Reference',
}
export const IN_THE_FOOTER = Object.keys(FOOTER_TITLES)

// Every link of the website's footer, with its words.
export const FOOTER = {
  '/my-representative': 'My representatives', '/members': 'Members of Congress', '/bills': 'Bills', '/this-week': 'This week', '/ask-your-ai': 'Ask your AI',
  '/incoming-congress': 'The new Congress', '/map': 'District map', '/compare': 'Campaign funding', '/chamber': 'Senate chamber',
  '/shutdown-tracker': 'Shutdown tracker', '/ai-congress': 'AI Congress', '/auth': 'Sign in',
  '/how-it-works': 'How it works', '/glossary': 'Glossary', '/government': 'How the government works', '/blog': 'Blog', '/data-sources': 'Data sources',
  '/methodology': 'Methodology', '/methodology/ai-explanations': 'AI explanations', '/methodology/corrections': 'Corrections',
  '/developers': 'For developers', '/developers/docs': 'API docs', '/open': 'Open data', '/llms.txt': 'llms.txt', '/developers#mcp': 'MCP',
  '/about': 'About', '/contact': 'Contact', 'https://github.com/Shoberman2/politalapp': 'GitHub', '/privacy': 'Privacy', '/terms': 'Terms',
}

// What stands under the profile picture of a signed-in reader, below their own account: all that the footer has and the menu has not.
export const ABOUT = {
  '/contact': 'Contact', '/about': 'About', '/data-sources': 'Data sources', '/methodology': 'Methodology',
  '/methodology/ai-explanations': 'AI explanations', '/methodology/corrections': 'Corrections', '/open': 'Open data', '/developers/docs': 'API docs',
  '/developers#mcp': 'MCP', '/llms.txt': 'llms.txt', 'https://github.com/Shoberman2/politalapp': 'GitHub', '/privacy': 'Privacy', '/terms': 'Terms',
}

// Every page where the menu has to stand, and what stands there. In test/e2e/platform.spec.ts nothing answers for the database but
// one vote, and the page of any other record says so. The page of a committee has a switch of its own in App.jsx.
export const EVERY_PAGE = {
  ...TITLES, ...FOOTER_TITLES, ...Object.fromEntries(BEHIND.flatMap(([, steps]) => steps.map(([, to, title]) => [to, title]))),
  '/find-my-representative': 'Find Your Representatives', '/incoming-congress/barry-moore': 'Barry Moore',
  '/politician/P000197-nancy-pelosi': 'Member not found', '/politician/P000197-nancy-pelosi/record': 'Member not found',
  '/bill/119/hr/1': 'Bill not found', '/vote/119/senate/2/305': 'On Passage', '/ai-congress/1': 'Session Not Found',
  '/methodology/corrections': 'Corrections', '/chamber/118': 'The Senate Chamber', '/chamber/118/house': 'The House Chamber',
  '/chamber/118/desk/5': 'The Senate Chamber', '/chamber/desk/5': 'The Senate Chamber', '/chamber/moment/some-day': 'The Senate Chamber',
}
