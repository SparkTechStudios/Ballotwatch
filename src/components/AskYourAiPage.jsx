import { useState } from 'react'
import { Link } from 'react-router-dom'
import AskExchange, { rich } from './AskExchange'
import PageHead from './PageHead'
import SEO from './SEO'
import { ASKED_ON, CONNECT, EXAMPLES, LOOKS_UP, MCP_URL } from '../data/askYourAi'
import { copyTextToClipboard } from '../utils/clipboard'
import '../styles/InfoPage.css'
import '../styles/AskYourAi.css'

function McpAddress() {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    if (!await copyTextToClipboard(MCP_URL)) return
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }
  return (
    <div className="mcp-address">
      <label htmlFor="mcp-address">MCP server address</label>
      <div className="zip-field">
        <input id="mcp-address" readOnly value={MCP_URL} onFocus={(e) => e.target.select()} />
        <button type="button" className="btn-primary" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <p className="visually-hidden" role="status">{copied ? 'The address is copied.' : ''}</p>
    </div>
  )
}

export default function AskYourAiPage() {
  return (
    <div className="bw info-page ip-wide ask-page">
      <SEO
        title="Ask Your AI About Congress: The BallotWatch MCP Server"
        description="Connect Claude, ChatGPT or another AI assistant to BallotWatch’s free MCP server and ask who represents you, how they voted and what a bill does. No account, no key."
        path="/ask-your-ai"
      />
      <PageHead>
        <div className="ip-inner">
          <h1 className="ip-title">Ask Your AI About Congress</h1>
          <p className="ip-lede">Connect Claude, ChatGPT or another assistant to our MCP server. It looks up members, votes and bills here, and each record comes with its official source. Free, with no account and no key.</p>
          <McpAddress />
        </div>
      </PageHead>

      <section>
        <div className="ip-inner">
          <h2>Real Questions, Real Answers</h2>
          <p className="ask-intro">We asked Claude on {ASKED_ON}, with only BallotWatch connected. The answers are word for word.</p>
          <div className="ask-examples">
            {EXAMPLES.map((example) => <AskExchange key={example.question} example={example} />)}
          </div>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <h2>Connect It Once</h2>
          <div className="ask-connect">
            {CONNECT.map(({ title, steps, code, guide, more }) => (
              <div key={title}>
                <h3>{title}</h3>
                {steps.map((step) => <p key={step}>{rich(step)}</p>)}
                {code && <pre>{code.map((line) => <code key={line}>{line}</code>)}</pre>}
                {guide && <p><a href={guide} target="_blank" rel="noopener noreferrer">{title}’s own guide</a></p>}
                {more && <p><Link to={more.to}>{more.label}</Link></p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <h2>What It Can Look Up</h2>
          <ul className="ask-looks">
            {LOOKS_UP.map(([title, body]) => <li key={title}><h3>{title}</h3><p>{body}</p></li>)}
          </ul>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <h2>What It Sends</h2>
          <p className="ask-intro">Your assistant sends us what it looks up: a ZIP code or an address, a name, a bill number. We log short inputs like a ZIP code. The street address it gives to find your representatives is not logged. Keep an address out of any other question: we try to remove house numbers from searches, but one can stay in the log. More in the <Link to="/privacy">privacy notice</Link>.</p>
        </div>
      </section>
    </div>
  )
}
