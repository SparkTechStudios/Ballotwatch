import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import PageHead from './PageHead'
import SEO from './SEO'
import '../styles/DeveloperPortal.css'

function DeveloperPortal() {
  const navigate = useNavigate()
  const { user } = useAuth()

  return (
    <div className="dev-portal">
      <SEO
        title="For Developers: API, MCP Server and Open Data"
        description="Build on the congressional record: a free JSON API with no key needed to read, an MCP server for Claude, ChatGPT and other AI assistants, and bulk open data."
        path="/developers"
      />

      <PageHead className="dev-hero">
        <h1>Build With Congressional Data</h1>
        <p className="dev-hero-subtitle">
          Look up votes with your AI assistant or download the full record.
        </p>
        <div className="dev-hero-actions">
          <button className="btn-outline" onClick={() => navigate('/developers/docs')}>
            Read the docs
          </button>
          <button className="btn-secondary" onClick={() => navigate('/open')}>
            Explore open data
          </button>
        </div>
      </PageHead>

      <section className="dev-agents" id="mcp">
        <div className="dev-open-data-copy">
          <h2>Ask Your Assistant</h2>
          <p>
            Connect your assistant to BallotWatch with this MCP address. <Link to="/ask-your-ai">How to connect each one</Link>
          </p>
          <pre className="dev-curl"><code>{'https://www.ballotwatch.io/mcp'}</code></pre>
        </div>
        <div className="dev-open-data-links">
          <a href="/.well-known/mcp/server-card.json">MCP server card</a>
          <a href="/llms.txt">llms.txt (site map for agents)</a>
          <a href="/llms-full.txt">Everything for agents in one file</a>
        </div>
      </section>

      <section className="dev-agents">
        <div className="dev-open-data-copy">
          <h2>Request Voting Records</h2>
          <p>
            Each IP can make 60 requests per minute and 5,000 per day. A free key raises the rate to 600 per minute.
          </p>
          <pre className="dev-curl"><code>{'curl https://www.ballotwatch.io/api/v1/members/P000197/votes?limit=5'}</code></pre>
        </div>
        <div className="dev-open-data-links">
          <a href={user ? '/developers/keys' : '/auth?next=/developers/keys'}>{user ? 'Get your API key' : 'Get a free key'}</a>
          <a href="/openapi.yaml">OpenAPI spec</a>
          <a href="/sitemap.xml">Sitemap</a>
        </div>
      </section>

      <section className="dev-endpoints">
        <h2>Explore the Endpoints</h2>
        <div className="dev-endpoint-grid">
          <div className="dev-endpoint-card">
            <code>GET /api/v1/members</code>
            <p>Filter the roster by state or chamber.</p>
          </div>
          <div className="dev-endpoint-card">
            <code>GET /api/v1/bills</code>
            <p>Read bill summaries and track progress.</p>
          </div>
          <div className="dev-endpoint-card">
            <code>GET /api/v1/members/:id/votes</code>
            <p>See how a member voted on each bill.</p>
          </div>
          <div className="dev-endpoint-card">
            <code>GET /api/v1/stats</code>
            <p>Compare attendance and party alignment.</p>
          </div>
          <div className="dev-endpoint-card">
            <code>GET /api/v1/votes/:rollCallId</code>
            <p>Check each vote and the final tally.</p>
          </div>
          <div className="dev-endpoint-card">
            <code>GET /api/v1/search</code>
            <p>Search by member name or bill keyword.</p>
          </div>
        </div>
      </section>

      <section className="dev-open-data">
        <div className="dev-open-data-copy">
          <h2>Download The Full Record</h2>
          <p>
            Download daily CC0 files or try a sample.
          </p>
        </div>
        <div className="dev-open-data-links">
          <a href="/open#download">Full record downloads (CC0)</a>
          <a href="/data/full/manifest.json">Open-data manifest</a>
          <a href="/data/datapackage.json">Sample Data Package metadata</a>
          <a href="/data/members-current.sample.csv">Members CSV sample</a>
          <a href="/data/bills-current-congress.sample.csv">Bills CSV sample</a>
          <a href="/data/sample-votes.json">Votes JSON sample</a>
          <a href="https://github.com/Shoberman2/politalapp/blob/main/docs/api/openapi.yaml">OpenAPI source</a>
        </div>
      </section>
    </div>
  )
}

export default DeveloperPortal
