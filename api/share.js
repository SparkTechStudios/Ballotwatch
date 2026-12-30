import {
  fetchCardData,
  formatBillNumber,
  congressOrdinal,
  formatDate,
  sentenceDate,
  clamp,
} from './_lib/billCard.js'
import { signedSummary } from './_lib/billSummary.js'

function escapeHtml(s) {
  if (s == null) return ''
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function originFrom(req) {
  const proto = req.headers['x-forwarded-proto'] || 'https'
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'www.ballotwatch.io'
  return `${proto}://${host}`
}

// The site's own font and colours (DESIGN.md), written out because this page
// stands alone: it is sent by the server without the app's stylesheet.
const FONT_FACE = `  @font-face { font-family: 'Hanken Grotesk'; src: url('/fonts/hanken-grotesk-latin-wght-normal.woff2') format('woff2'); font-weight: 100 900; font-display: swap; }`

function renderNotFound(origin) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Bill not found | BallotWatch</title>
<meta name="robots" content="noindex" />
<style>
${FONT_FACE}
  body { font-family: 'Hanken Grotesk', sans-serif; background: #fff; color: #10161F; max-width: 680px; margin: 96px auto; padding: 24px; font-size: 18px; line-height: 1.55; }
  h1 { font-size: clamp(40px, 7vw, 72px); line-height: 1; letter-spacing: -0.05em; margin: 0 0 20px; }
  a { color: #0155AE; }
</style>
</head>
<body>
  <h1>Bill not found</h1>
  <p>We couldn't find that bill. <a href="${origin}/bills">Browse all bills on BallotWatch</a>.</p>
</body>
</html>`
}

function renderHtml(data, origin) {
  const { bill, parsed, tally, question, summary } = data
  const billNumber = formatBillNumber(parsed)
  const congress = congressOrdinal(parsed.congress)
  const cardDate = sentenceDate(tally?.date || formatDate(bill.introduced_at))
  const title = bill.title || billNumber
  const yea = tally?.yea || 0
  const nay = tally?.nay || 0
  const total = yea + nay
  const yeaPct = total > 0 ? (yea / total) * 100 : 0
  const tallyHeadline = tally
    ? [question ? clamp(question, 60) : 'Vote', tally.chamber ? tally.chamber.charAt(0) + tally.chamber.slice(1).toLowerCase() : null]
        .filter(Boolean)
        .join(' · ')
    : null

  // The app URL is the one canonical for a bill; this card is a social
  // preview only, so it points at the app page and stays out of the index.
  const canonical = `${origin}/bill/${parsed.congress}/${parsed.billType}/${parsed.number}`
  // Capitol photo as the static OG image. Bill-specific text still varies in
  // og:title and og:description, but the image is constant — crawlers (iMessage,
  // X, Slack) get a reliable, fast, always-cached preview instead of waiting on
  // an Edge function that sometimes never renders in time.
  const ogImage = `${origin}/congress.jpg`
  const appUrl = `${origin}/bill/${parsed.congress}/${parsed.billType}/${parsed.number}`
  const sourceUrl = bill.source_url || `https://www.congress.gov/bill/${parsed.congress}th-congress/${parsed.billType === 'hr' ? 'house-bill' : parsed.billType === 's' ? 'senate-bill' : `${parsed.billType}-bill`}/${parsed.number}`

  const metaDescription = signedSummary(data, 200, clamp) || clamp(`${billNumber}: ${title}`, 200)
  const socialTitle = clamp(`${billNumber}: ${title}`, 110)

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(socialTitle)} | BallotWatch</title>
<meta name="description" content="${escapeHtml(metaDescription)}" />
<link rel="canonical" href="${escapeHtml(canonical)}" />
<meta name="robots" content="noindex, follow" />

<meta property="og:type" content="article" />
<meta property="og:url" content="${escapeHtml(canonical)}" />
<meta property="og:title" content="${escapeHtml(socialTitle)}" />
<meta property="og:description" content="${escapeHtml(metaDescription)}" />
<meta property="og:image" content="${escapeHtml(ogImage)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:site_name" content="BallotWatch" />

<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${escapeHtml(socialTitle)}" />
<meta name="twitter:description" content="${escapeHtml(metaDescription)}" />
<meta name="twitter:image" content="${escapeHtml(ogImage)}" />

<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
<meta name="theme-color" content="#00479F" />

<style>
${FONT_FACE}
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: #fff;
    color: #10161F;
    font-family: 'Hanken Grotesk', sans-serif;
    font-size: 18px;
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  a { color: #0155AE; }
  .sky { background: linear-gradient(#00479F, #0155AE); color: #fff; text-align: center; padding: 24px 20px clamp(56px, 7vw, 96px); }
  .masthead { display: flex; justify-content: space-between; align-items: center; gap: 16px; max-width: 1180px; margin: 0 auto clamp(48px, 7vw, 88px); }
  .brand { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; color: #fff; font-size: 20px; font-weight: 650; letter-spacing: -0.03em; text-decoration: none; }
  .brand img { width: 36px; height: 20px; }
  .bill-no { font-size: 20px; font-weight: 500; }
  h1 { max-width: 20ch; margin: 14px auto 0; font-size: clamp(38px, 5.6vw, 76px); font-weight: 680; line-height: 1; letter-spacing: -0.05em; text-wrap: balance; }
  h1.is-long { max-width: 30ch; font-size: clamp(28px, 3.6vw, 46px); line-height: 1.08; letter-spacing: -0.04em; }
  .wrap { max-width: 760px; margin: 0 auto; padding: clamp(48px, 6vw, 80px) 20px 96px; }
  .one-liner { margin: 0; font-size: 21px; line-height: 1.5; }
  .tally-block { margin-top: 56px; }
  .tally-numbers { display: flex; flex-wrap: wrap; gap: 8px 48px; font-variant-numeric: tabular-nums; }
  .tally-numbers span { display: flex; align-items: baseline; gap: 10px; font-size: 26px; font-weight: 600; letter-spacing: -0.02em; }
  .tally-numbers b { font-size: clamp(72px, 12vw, 128px); font-weight: 680; line-height: .9; letter-spacing: -0.06em; }
  .tally-bar { display: flex; gap: 4px; margin-top: 28px; height: 14px; border-radius: 99px; overflow: hidden; }
  .tally-bar .yea-fill { background: #0155AE; }
  .tally-bar .nay-fill { background: #10161F; }
  .tally-label { margin: 18px 0 0; color: #4B5563; }
  .actions { margin-top: 48px; display: flex; gap: 12px 28px; align-items: center; flex-wrap: wrap; }
  .btn-primary { display: inline-block; padding: 15px 28px; border-radius: 99px; background: #0155AE; color: #fff; font-weight: 600; text-decoration: none; }
  .btn-primary:hover { background: #01418A; }
  .btn-secondary { padding: 12px 0; font-weight: 600; text-decoration: none; }
  .btn-secondary:hover { text-decoration: underline; }
  :focus-visible { outline: 3px solid #7DB8FF; outline-offset: 3px; }
  .footer { margin-top: 72px; color: #4B5563; font-size: 16px; }
</style>
</head>
<body>
  <header class="sky">
    <div class="masthead">
      <a class="brand" href="${escapeHtml(origin)}/"><img src="/capitol-logo.svg" alt="" />BallotWatch</a>
      ${cardDate ? `<span class="date">${escapeHtml(cardDate)}</span>` : ''}
    </div>
    <div class="bill-no">${escapeHtml(billNumber)} · ${escapeHtml(congress)} Congress</div>
    <h1${title.length > 70 ? ' class="is-long"' : ''}>${escapeHtml(title)}</h1>
  </header>
  <div class="wrap">
    <article>
      ${summary ? `<p class="one-liner">${escapeHtml(summary)}</p><p class="tally-label">${data.summary_source === 'crs' ? 'Official summary by the Congressional Research Service' : 'Written by AI from the bill’s official text'}</p>` : ''}

      <div class="tally-block">
        ${
          tally
            ? `
        <div class="tally-numbers">
          <span class="yea"><b>${yea}</b> Yes</span>
          <span class="nay"><b>${nay}</b> No</span>
        </div>
        <div class="tally-bar" aria-hidden="true">
          <span class="yea-fill" style="width: ${yeaPct.toFixed(2)}%"></span>
          <span class="nay-fill" style="width: ${(100 - yeaPct).toFixed(2)}%"></span>
        </div>
        <p class="tally-label">${escapeHtml(tallyHeadline)}</p>
        `
            : `<p class="tally-label">${bill.policy_area ? `${escapeHtml(bill.policy_area)} · ` : ''}${bill.introduced_at ? `Introduced ${escapeHtml(sentenceDate(formatDate(bill.introduced_at)))}` : 'No votes yet'}</p>`
        }
      </div>

      <div class="actions">
        <a class="btn-primary" href="${escapeHtml(appUrl)}">View full details on BallotWatch</a>
        <a class="btn-secondary" href="${escapeHtml(sourceUrl)}" rel="noopener" target="_blank">Source: Congress.gov</a>
      </div>
    </article>

    <footer class="footer">
      Vote data from Congress.gov · AI explanations are summaries, not legal advice ·
      <a href="${escapeHtml(origin)}/">BallotWatch</a>
    </footer>
  </div>
</body>
</html>`
}

export default async function handler(req, res) {
  try {
    const origin = originFrom(req)
    const billId = (req.query && req.query.bill) || null

    if (!billId) {
      res.setHeader('Cache-Control', 'public, max-age=300')
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8').send(renderNotFound(origin))
      return
    }

    const data = await fetchCardData(billId)
    if (!data) {
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300')
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8').send(renderNotFound(origin))
      return
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400')
    res.status(200).send(renderHtml(data, origin))
  } catch (err) {
    console.error('[share]', err.message)
    res.setHeader('Cache-Control', 'no-store')
    res.status(503).setHeader('Content-Type', 'text/plain; charset=utf-8').send('This page could not be loaded just now. Please try again.')
  }
}
