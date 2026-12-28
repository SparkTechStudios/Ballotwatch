import { Link } from 'react-router-dom'
import AskExchange from './AskExchange'
import LetterStarter from './LetterStarter'
import LookupStudy from './LookupStudy'
import { LookupBand } from './ClosingCta'
import RecordPhone from './RecordPhone'
import SEO from './SEO'
import VoteCrowd from './VoteCrowd'
import ZipField from './ZipField'
import { FEATURED_VOTE, FEATURED_VOTES } from '../data/featuredVote'
import { ASKED_ON, HOME_EXAMPLE } from '../data/askYourAi'
import { LANDING_FAQ as FAQ } from '../data/landingFaq'
import { newSenatorsCopy } from '../data/newCongress'
import { useTermStarted } from '../utils/useTermStarted'
import { HOME_TITLE, HOME_DESCRIPTION, HOME_H1, HOME_MISSION, homeJsonLdGraph } from '../data/homeSeo'
import '../styles/Landing.css'

const [H1_START, H1_END] = HOME_H1.split(/(?<=,) /)

function Landing() {
  useTermStarted() // draws the page again when the new Congress begins
  const newSenators = newSenatorsCopy()
  return (
    <div className="bw landing">
      <SEO fullTitle={HOME_TITLE} description={HOME_DESCRIPTION} path="/" schema={homeJsonLdGraph({ dateModified: null })} />

      {/* ===== HERO: the Capitol under its own sky, and the lookup ===== */}
      <section className="hero sky">
        <div className="hero-inner">
          <h1 className="hero-title">{H1_START} <span>{H1_END}</span></h1>
          <p className="hero-mission">{HOME_MISSION}</p>
          <ZipField />
          <LookupStudy />
        </div>
        <div className="hero-building">
          <picture>
            <source media="(max-width: 760px)" srcSet="/sky/capitol-phone.webp" />
            <img src="/sky/capitol-2000.webp" srcSet="/sky/capitol-2000.webp 2000w, /sky/capitol-3360.webp 3360w" sizes="max(107vw, 1500px)"
              width="3360" height="2799" alt="The United States Capitol under a deep blue sky" />
          </picture>
        </div>
      </section>

      {/* ===== ONE REAL VOTE: every senator, grouped by how they voted ===== */}
      <section className="home-vote" aria-labelledby="home-vote-h">
        <div className="say">
          <h2 id="home-vote-h">{FEATURED_VOTE.title}</h2>
          <p>The {FEATURED_VOTE.chamber}, {FEATURED_VOTE.date}. Choose any face to see who it is.</p>
        </div>
        <VoteCrowd votes={FEATURED_VOTES} />
      </section>

      <section className="does" aria-labelledby="does-h">
        <h2 id="does-h">What The Bill Does</h2>
        <div className="does-lines">
          {FEATURED_VOTE.does.map(([lead, rest]) => <p key={lead}><b>{lead}</b>{rest}</p>)}
        </div>
        <p className="does-source">Plain English summary, written by AI from the <Link to={FEATURED_VOTE.billPath}>bill text</Link>. Count from the <a href={FEATURED_VOTE.source}>official Senate record</a>.</p>
        <div className="does-links">
          <Link className="btn-outline" to={FEATURED_VOTE.path}>See the full vote</Link>
          <Link className="btn-text" to="/this-week">Recent votes</Link>
        </div>
      </section>

      <section className="home-record" aria-labelledby="home-record-h">
        <div className="say"><h2 id="home-record-h">Know Their Record</h2></div>
        <RecordPhone />
      </section>

      {/* ===== THE MCP SERVER: a real question and Claude's own answer ===== */}
      <section className="home-ask" aria-labelledby="home-ask-h">
        <div className="say">
          <h2 id="home-ask-h">Ask Your Own AI</h2>
          <p>Connect Claude or ChatGPT to our free MCP server and ask about Congress in your own words.</p>
        </div>
        <AskExchange example={HOME_EXAMPLE} play />
        <p className="home-ask-note">Claude’s answer on {ASKED_ON}, word for word.</p>
        <Link className="btn-outline" to="/ask-your-ai">Connect your AI</Link>
      </section>

      <section className="home-write" aria-labelledby="home-write-h">
        <div className="say">
          <h2 id="home-write-h">Tell Them What You Think</h2>
          <p>BallotWatch starts the message. You make it yours.</p>
        </div>
        <LetterStarter keep />
      </section>

      <section className="home-incoming" aria-labelledby="home-incoming-h">
        <div className="say">
          <h2 id="home-incoming-h">{newSenators.title}</h2>
          <p>{newSenators.body}</p>
        </div>
        <figure>
          <img src="/gov/primer-vote.jpg" width="1400" height="914" alt="Senators seated at their desks in the Senate chamber" loading="lazy" />
          <figcaption>The Senate in 2010. Photo by the U.S. Senate Photo Studio.</figcaption>
        </figure>
        <Link className="btn-outline" to="/incoming-congress">{newSenators.link}</Link>
      </section>

      {/* ===== FAQ: one question open at a time ===== */}
      <section className="faq" aria-labelledby="faq-title">
        <h2 id="faq-title">Common Questions</h2>
        <div className="faq-list">
          {FAQ.map((item) => (
            <details key={item.q} className="faq-item" name="landing-faq">
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </section>

      <LookupBand />
    </div>
  )
}

export default Landing
