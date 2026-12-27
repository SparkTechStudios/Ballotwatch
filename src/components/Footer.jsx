import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { BRAND } from '../config/brand'
import { SHOW_BILL_ALERTS } from '../config/features'
import { usePlatform } from '../utils/usePlatform'

// The one site-wide footer, rendered once by App after <Routes>. It wraps
// itself in `.bw` so the .bw-scoped footer styles in broadsheet.css apply on
// pages that don't use the broadsheet root.

const GITHUB_URL = 'https://github.com/Shoberman2/politalapp'

// Every page of the site is here (test/components/Platform.reach.test.jsx).
// `href` entries are static files or hash anchors that react-router's <Link>
// won't serve or scroll to; everything else is a client-side route. `platform`
// is the page a signed-in reader gets instead: the same list, with search.
const COLUMNS = [
  {
    title: 'Explore',
    wide: true,
    links: [
      { label: 'My representatives', to: '/my-representative' },
      { label: 'Members of Congress', to: '/members', platform: '/all' },
      { label: 'Bills', to: '/bills' },
      { label: 'This week', to: '/this-week' },
      { label: 'Ask your AI', to: '/ask-your-ai' },
      { label: 'The new Congress', to: '/incoming-congress' },
      { label: 'District map', to: '/map' },
      { label: 'Campaign funding', to: '/compare' },
      { label: 'Senate chamber', to: '/chamber' },
      { label: 'Shutdown tracker', to: '/shutdown-tracker' },
      { label: 'AI Congress', to: '/ai-congress' },
      SHOW_BILL_ALERTS && { label: 'Bill alerts', to: '/alerts' },
      { label: 'Sign in', to: '/auth' },
    ],
  },
  {
    title: 'Learn',
    links: [
      { label: 'How it works', to: '/how-it-works' },
      { label: 'Glossary', to: '/glossary' },
      { label: 'How the government works', to: '/government' },
      { label: 'Blog', to: '/blog' },
      { label: 'Data sources', to: '/data-sources' },
      { label: 'Methodology', to: '/methodology' },
      { label: 'AI explanations', to: '/methodology/ai-explanations' },
      { label: 'Corrections', to: '/methodology/corrections' },
    ],
  },
  {
    title: 'Build',
    links: [
      { label: 'For developers', to: '/developers' },
      { label: 'API docs', to: '/developers/docs' },
      { label: 'Open data', to: '/open' },
      { label: 'llms.txt', href: '/llms.txt' },
      { label: 'MCP', href: '/developers#mcp' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About', to: '/about' },
      { label: 'Contact', to: '/contact' },
      { label: 'GitHub', href: GITHUB_URL, external: true },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy', to: '/privacy' },
      { label: 'Terms', to: '/terms' },
    ],
  },
]

function FooterLink({ link, platform }) {
  if (link.to) return <Link to={(platform && link.platform) || link.to}>{link.label}</Link>
  if (link.external) {
    return <a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>
  }
  return <a href={link.href}>{link.label}</a>
}

function Footer() {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const platform = usePlatform()
  // As in the masthead: the landing page never shows signed-in state.
  const signedIn = platform || (Boolean(user) && pathname !== '/')
  return (
    <div className="bw bw-footer">
      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-cols">
            {COLUMNS.map((col) => (
              <nav className={col.wide ? 'footer-col is-wide' : 'footer-col'} key={col.title} aria-label={col.title}>
                <h4>{col.title}</h4>
                <ul>
                  {col.links.filter((link) => link && !(signedIn && link.to === '/auth')).map((link) => (
                    <li key={link.label}><FooterLink link={link} platform={platform} /></li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
          {/* The mark and the small print. No button and no tagline here: the
              closing band above carries the one primary action. */}
          <div className="footer-bottom">
            <Link className="footer-home" to="/" aria-label={`${BRAND.name} home`}>
              <span className="brand-mark"><img src="/capitol-logo.svg" alt="" /></span>
            </Link>
            <p className="footer-studio">
              {/* The whole mark in the studio's gold (~/sparktech/public/logo.svg), not its browser-tab icon. */}
              <img className="studio-mark" src="/sparktech-studios.svg" width="34" height="34" alt="" />
              &copy; {new Date().getFullYear()} SparkTech Studios
            </p>
            <p>Not affiliated with the U.S. Congress.</p>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default Footer
