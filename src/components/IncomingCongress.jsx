import { useState } from 'react'
import SenatorPortrait from './SenatorPortrait'
import { Link, useParams } from 'react-router-dom'
import PageHead from './PageHead'
import SEO from './SEO'
import { directory, transitionMeta, groups, detail, senators, representatives, sources } from '../data/transition'
import '../styles/InfoPage.css'
import '../styles/Transition.css'

export function IncomingProfile() {
  const { slug } = useParams()
  const member = [...senators, ...representatives].find(m => m.slug === slug)
  return <article className="bw transition-profile">
    <SEO noindex title={member?.name || 'Profile unavailable'} path={directory + '/' + slug} description="2026 congressional election profile" />
    <Link className="btn-text" to={directory}>Incoming Congress</Link>
    {member ? <>
      <header>
        <SenatorPortrait member={member} size={108} />
        <div>
          <h1>{member.name}</h1>
          <p>{member.office} · {member.seat} · {member.party}</p>
        </div>
      </header>
      <h2>2026 Election</h2>
      <p>{member.prior
        ? (member.status === 'Already serving' ? 'Succeeded ' : 'Elected to succeed ') + member.prior + '.'
        : member.office === 'Delegate' ? 'Elected as a nonvoting House delegate.' : 'Elected to represent ' + member.seat + ' in the 120th Congress.'}</p>
      {member.status !== 'Elected in 2026' && <p>{member.status}.</p>}
      {member.bio && <p>{member.bio}</p>}
      <a className="btn-text" href={sources.find(([label]) => label === (member.prior ? 'Senate election list' : 'House election list'))[1]}>Election source</a>
    </> : <h1>Profile Unavailable</h1>}
  </article>
}

export default function IncomingCongress() {
  const [query, setQuery] = useState('')
  const visible = groups.map(g => ({ ...g, rows: g.rows.filter(r =>
    (r.name + ' ' + r.seat).toLowerCase().includes(query.trim().toLowerCase())) })).filter(g => g.rows.length)
  return <div className="bw info-page transition-page">
    <SEO {...transitionMeta} path={directory} />
    <PageHead as="header"><div className="ip-inner"><h1 className="ip-title">{transitionMeta.h1}</h1><p className="ip-lede">{transitionMeta.lede}</p></div></PageHead>
    <input type="search" aria-label="Filter by name or state" placeholder="Search by name or state" value={query} onChange={e => setQuery(e.target.value)} />
    <nav aria-label="Congress sections">{visible.map(g => <a key={g.title} className="btn-text" href={'#' + g.title.replaceAll(' ', '-')}>{g.title}</a>)}</nav>
    {!visible.length && <p role="status">No matches. Try a full state name.</p>}
    {visible.map(g => <section key={g.title} id={g.title.replaceAll(' ', '-')}>
      <h2>{g.title}</h2>
      {g.note && <p>{g.note}</p>}
      <ul>{g.rows.map(r => <li key={r.name}>
        <SenatorPortrait member={r} lazy />
        <div>
          {r.path ? <Link to={r.path}>{r.name}</Link> : <strong>{r.name}</strong>}
          <span>{detail(r)}</span>
        </div>
      </li>)}</ul>
    </section>)}
    <section><h2>Sources</h2>{sources.map(([label, href]) => <a key={href} className="btn-text" href={href}>{label}</a>)}<a className="btn-text" href="/senate-120/credits.txt">Photo credits</a></section>
  </div>
}
