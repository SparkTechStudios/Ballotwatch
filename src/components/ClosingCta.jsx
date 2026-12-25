import { Link, useLocation } from 'react-router-dom'
import { GUEST_LOOKUP_PATH, isGatedPath } from '../config/access'
import { CTA_LABEL, lookupHref } from '../config/cta'
import { recordPilotStart } from '../services/lookupPilot'

export function LookupAction() {
  const { search } = useLocation()
  return <Link className="btn-primary lookup-action" to={lookupHref(search)} onClick={recordPilotStart}>{CTA_LABEL}</Link>
}

// The lookup page is where the band leads, so it has none.
const SKIP = [/^\/$/, new RegExp(`^${GUEST_LOOKUP_PATH}/?$`, 'i'), /^\/auth(?:\/|$)/i, /^\/privacy\/?$/i, /^\/terms\/?$/i]

export function showsClosingCta(pathname) {
  return !SKIP.some((re) => re.test(pathname)) && !isGatedPath(pathname)
}

// The words follow the page: a vote page asks about that vote.
export function closingTitle(pathname) {
  return /^\/vote\//i.test(pathname) ? 'How Did Yours Vote?' : 'Who Speaks For You?'
}

export function LookupBand() {
  const { pathname } = useLocation()
  return (
    <section className="closing-cta finale" aria-labelledby="closing-cta-title">
      <div className="closing-cta-copy">
        <h2 id="closing-cta-title">{closingTitle(pathname)}</h2>
        <LookupAction />
      </div>
      <div className="closing-cta-dome">
        <img src="/sky/dome-1800.webp" srcSet="/sky/dome-1800.webp 1800w, /sky/dome-3200.webp 3200w" sizes="max(100vw, 3300px)" width="4000" height="2130" alt="" loading="lazy" />
      </div>
    </section>
  )
}

export default function ClosingCta() {
  const { pathname } = useLocation()
  return showsClosingCta(pathname) ? <LookupBand /> : null
}
