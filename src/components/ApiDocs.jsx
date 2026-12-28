import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import SEO from './SEO'
import '../styles/ApiDocs.css'

const ENDPOINTS = [
  {
    method: 'GET',
    path: '/api/v1/members',
    description: 'List all members of Congress with optional filters.',
    params: [
      { name: 'state', type: 'string', description: 'Two-letter state code (e.g., CA, NY)' },
      { name: 'chamber', type: 'string', description: '"house" or "senate"' },
      { name: 'party', type: 'string', description: 'Party name filter (e.g., Democrat, Republican)' },
      { name: 'offset', type: 'integer', description: 'Pagination offset (default: 0)' },
      { name: 'limit', type: 'integer', description: 'Results per page, max 100 (default: 20)' },
    ],
    example: '/api/v1/members?state=CA&chamber=house&limit=10',
    response: `{
  "data": [
    {
      "id": "G000559",
      "name": "John Garamendi",
      "chamber": "house",
      "state": "CA",
      "district": "8",
      "party": "Democrat",
      "photo_url": "..."
    }
  ],
  "pagination": { "offset": 0, "limit": 10, "total": 52 },
  "meta": { "api_version": "v1", "data_updated_at": "2026-04-13T11:00:00Z" }
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/members/:bioguideId',
    description: 'Get details for a single member by BioGuide ID.',
    params: [],
    example: '/api/v1/members/P000197',
    response: `{
  "data": {
    "id": "P000197",
    "name": "Nancy Pelosi",
    "chamber": "house",
    "state": "CA",
    "district": "11",
    "party": "Democrat"
  },
  "meta": { "api_version": "v1" }
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/members/:bioguideId/votes',
    description: 'Get voting history for a member, joined with bill metadata.',
    params: [
      { name: 'offset', type: 'integer', description: 'Pagination offset' },
      { name: 'limit', type: 'integer', description: 'Results per page, max 100' },
    ],
    example: '/api/v1/members/P000197/votes?limit=5',
    response: `{
  "data": [
    {
      "id": 12345,
      "position": "Yea",
      "voted_at": "2026-04-10",
      "roll_call_id": "house-119-1-123",
      "bill": {
        "id": "119-hr-1234",
        "title": "Affordable Insulin Act",
        "crs_summary": null,
        "summary": "This bill would ...",
        "summary_source": "ai-bill-text",
        "policy_area": "Health"
      }
    }
  ],
  "pagination": { "offset": 0, "limit": 5, "total": 142 }
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/members/:bioguideId/stats',
    description: 'Get voting totals for a member, one row for each Congress. party_loyalty_pct is the share of yes and no votes that went with most of their party, or of the one they caucus with, as a whole number: 100 only when every vote did, 0 only when none did. Independents are counted with the party they caucus with, and the party is the one the member belongs to today, for the whole Congress. An evenly split party has no majority. It is null before the first yes or no vote, and for an independent without a caucus.',
    params: [],
    example: '/api/v1/members/P000197/stats',
    response: `{
  "data": {
    "member": { "id": "P000197", "name": "Nancy Pelosi", ... },
    "stats": [
      {
        "congress": 119,
        "total_votes": 142,
        "yea_count": 98,
        "nay_count": 34,
        "party_loyalty_pct": 94
      }
    ]
  }
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/bills',
    description: 'List bills with filters for policy area, date range, and keyword search. A bill’s summary is the official one, or one sentence AI wrote from the bill’s text. summary_source says which.',
    params: [
      { name: 'policy_area', type: 'string', description: 'Filter by policy area (e.g., Health, Defense)' },
      { name: 'search', type: 'string', description: 'Keyword search in bill titles' },
      { name: 'date_from', type: 'date', description: 'Filter by introduction date (YYYY-MM-DD)' },
      { name: 'date_to', type: 'date', description: 'Filter by introduction date (YYYY-MM-DD)' },
      { name: 'offset', type: 'integer', description: 'Pagination offset' },
      { name: 'limit', type: 'integer', description: 'Results per page, max 100' },
    ],
    example: '/api/v1/bills?policy_area=Health&limit=5',
  },
  {
    method: 'GET',
    path: '/api/v1/bills/:id',
    description: 'Get a single bill with full details, its summary, and related articles. summary_source is "crs" for the official summary. Every value that starts with "ai-" was written by AI.',
    params: [],
    example: '/api/v1/bills/119-hr-1234',
    response: `{
  "data": {
    "id": "119-hr-1234",
    "title": "Affordable Insulin Act",
    "crs_summary": null,
    "summary": "This bill would ...",
    "summary_source": "ai-bill-text",
    "policy_area": "Health",
    "articles": []
  }
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/votes',
    description: 'List roll call votes with enriched member and bill data. bill_summary_source says who wrote bill_summary.',
    params: [
      { name: 'chamber', type: 'string', description: '"house" or "senate"' },
      { name: 'date_from', type: 'date', description: 'Filter by vote date' },
      { name: 'date_to', type: 'date', description: 'Filter by vote date' },
      { name: 'offset', type: 'integer', description: 'Pagination offset' },
      { name: 'limit', type: 'integer', description: 'Results per page, max 100' },
    ],
    example: '/api/v1/votes?chamber=senate&limit=10',
  },
  {
    method: 'GET',
    path: '/api/v1/votes/:rollCallId',
    description: 'Get a full roll call: every member\'s vote, party breakdown, and bill info.',
    params: [],
    example: '/api/v1/votes/house-119-1-123',
  },
  {
    method: 'GET',
    path: '/api/v1/stats',
    description: 'Aggregate statistics for vote and bill patterns.',
    params: [
      { name: 'type', type: 'string', description: '"party_loyalty" (share of yes and no votes with most of their party, or of the one they caucus with, independents counted with that party; an independent without a caucus and a member with ten or fewer recorded votes or without a yes or no vote are left out), "attendance", or "bills_by_area"' },
      { name: 'chamber', type: 'string', description: '"house" or "senate" (for party_loyalty)' },
      { name: 'limit', type: 'integer', description: 'Number of results (default: 20)' },
    ],
    example: '/api/v1/stats?type=party_loyalty&chamber=senate&limit=10',
  },
  {
    method: 'GET',
    path: '/api/v1/search',
    description: 'Cross-table search for members and bills.',
    params: [
      { name: 'q', type: 'string', required: true, description: 'Search query' },
      { name: 'type', type: 'string', description: '"members", "bills", or omit for both' },
      { name: 'limit', type: 'integer', description: 'Results per type (default: 10)' },
    ],
    example: '/api/v1/search?q=pelosi&type=members',
  },
]

function ApiDocs() {
  const [activeEndpoint, setActiveEndpoint] = useState(0)
  const navigate = useNavigate()

  const endpoint = ENDPOINTS[activeEndpoint]

  return (
    <div className="api-docs">
      <SEO
        title="BallotWatch API Reference"
        description="Hosted API reference, OpenAPI source, and sample data links for BallotWatch congressional data."
        path="/developers/docs"
      />
      <div className="api-docs-header">
        <h1>API Reference</h1>
        <p>Base URL: <code>https://www.ballotwatch.io</code></p>
        <p>
          OpenAPI spec: <a href="/openapi.yaml">/openapi.yaml</a> · agents start at <a href="/llms.txt">/llms.txt</a>
          {' '} · Full data (CC0, daily): <a href="/data/full/manifest.json">/data/full/manifest.json</a>
        </p>
      </div>

      <div className="api-docs-layout">
        {/* Sidebar */}
        <nav className="api-docs-nav">
          <h3 className="api-docs-nav-title">Endpoints</h3>
          {ENDPOINTS.map((ep, i) => (
            <button
              key={i}
              className={`api-docs-nav-item btn-toggle ${i === activeEndpoint ? 'active' : ''}`}
              onClick={() => setActiveEndpoint(i)}
            >
              <span className="api-docs-method">{ep.method}</span>
              <span className="api-docs-path">{ep.path}</span>
            </button>
          ))}
          <button className="api-docs-nav-cta btn-primary btn-sm" onClick={() => navigate('/developers/keys')}>
            Get API key
          </button>
          <button className="api-docs-nav-secondary btn-secondary btn-sm" onClick={() => navigate('/open')}>
            Open data
          </button>
        </nav>

        {/* Content */}
        <div className="api-docs-content">
          <div className="api-docs-endpoint">
            <div className="api-docs-endpoint-header">
              <span className="api-docs-method-badge">{endpoint.method}</span>
              <code className="api-docs-endpoint-path">{endpoint.path}</code>
            </div>
            <p className="api-docs-endpoint-desc">{endpoint.description}</p>

            {/* Parameters */}
            {endpoint.params.length > 0 && (
              <div className="api-docs-section">
                <h3>Parameters</h3>
                <div className="api-docs-table-wrap"><table className="api-docs-params-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th>Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {endpoint.params.map(p => (
                      <tr key={p.name}>
                        <td><code>{p.name}</code>{p.required && <span className="api-docs-required">required</span>}</td>
                        <td>{p.type}</td>
                        <td>{p.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              </div>
            )}

            {/* Example */}
            {endpoint.example && (
              <div className="api-docs-section">
                <h3>Example Request</h3>
                <pre className="api-docs-code">
{`curl -H "Authorization: Bearer bw_live_your_key_here" \\
  "https://www.ballotwatch.io${endpoint.example}"`}
                </pre>
              </div>
            )}

            {/* Response */}
            {endpoint.response && (
              <div className="api-docs-section">
                <h3>Example Response</h3>
                <pre className="api-docs-code">{endpoint.response}</pre>
              </div>
            )}
          </div>

          {/* Auth section */}
          <div className="api-docs-auth-section">
            <h3>Authentication</h3>
            <p>
              GET requests need no key. Send one to raise your rate limit; keys are optional
              on every read endpoint and go in the Authorization header:
            </p>
            <pre className="api-docs-code">Authorization: Bearer bw_live_your_key_here</pre>
            <p>Claim a free key at <a href="/developers/keys">/developers/keys</a>.</p>

            <h3>Open Data</h3>
            <p>
              Need everything? Download every member, bill, roll call and vote as daily gzip CSV or NDJSON files,
              dedicated to the public domain (CC0 1.0). The list of files is at <a href="/data/full/manifest.json">/data/full/manifest.json</a> (or
              {' '}<code>GET /api/v1/datasets</code>), schemas at <a href="/data/full/datapackage.json">/data/full/datapackage.json</a>,
              and the overview at <a href="/open#download">/open</a>. Small schema samples stay at <a href="/data/datapackage.json">/data/datapackage.json</a>.
            </p>

            <h3>Rate Limits</h3>
            <div className="api-docs-table-wrap"><table className="api-docs-params-table">
              <thead>
                <tr><th>Access</th><th>Limit</th></tr>
              </thead>
              <tbody>
                <tr><td>No key</td><td>60 per minute, 5,000 per day, per IP</td></tr>
                <tr><td>Free key</td><td>600 per minute, no monthly cap</td></tr>
              </tbody>
            </table></div>
            <p>
              Over the limit, the API returns <code>429 Too Many Requests</code> with <code>Retry-After</code>,{' '}
              <code>X-RateLimit-Limit</code>, and <code>X-RateLimit-Remaining</code> headers; the body's{' '}
              <code>error.window</code> says whether the minute, day, or month window was hit. Responses to
              requests without a key are cached at the edge for five minutes. Every response carries{' '}
              <code>meta.data_updated_at</code>; single records add a <code>Link: &lt;official source&gt;; rel="canonical"</code> header.
            </p>

            <h3>Error Codes</h3>
            <div className="api-docs-table-wrap"><table className="api-docs-params-table">
              <thead>
                <tr><th>Status</th><th>Code</th><th>Description</th></tr>
              </thead>
              <tbody>
                <tr><td>401</td><td>UNAUTHORIZED</td><td>Malformed or unknown API key (keyless GET is allowed)</td></tr>
                <tr><td>403</td><td>KEY_REVOKED</td><td>API key has been revoked</td></tr>
                <tr><td>403</td><td>SUBSCRIPTION_INACTIVE</td><td>No active subscription</td></tr>
                <tr><td>404</td><td>NOT_FOUND</td><td>Resource not found</td></tr>
                <tr><td>429</td><td>RATE_LIMIT_EXCEEDED</td><td>Per-minute, per-day, or monthly limit reached</td></tr>
                <tr><td>503</td><td>SERVICE_UNAVAILABLE</td><td>Temporary outage, retry later</td></tr>
              </tbody>
            </table></div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default ApiDocs
