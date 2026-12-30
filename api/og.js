// Share images (edge): /api/og?kind=record&id=P000197 (also kind=member, and an
// id with its name slug, "P000197-nancy-pelosi") renders a 1200x630 member
// card with name, party, seat and vote tally; /api/og?bill=119-hr-1 renders a
// bill card. Written without JSX on purpose: Vercel builds only plain .js/.ts
// functions in this Vite (non-Next) project, so the old api/og.jsx returned
// NOT_FOUND in production. `h` below is the element shape @vercel/og (satori)
// reads; there is no React dependency here.

import { ImageResponse } from "@vercel/og";
import {
  fetchCardData,
  formatBillNumber,
  congressOrdinal,
  formatDate,
  sentenceDate,
  clamp
} from "./_lib/billCard.js";
import { fetchRecordCardData } from "./_lib/recordCard.js";
import { partyLetter, recordSeatTitle } from "../shared/memberRecord.js";
import { parseMemberSegment } from "../shared/memberSlug.js";
import { withinCongress } from "../shared/congressCalendar.js";
import { STATE_NAMES } from "../src/utils/states.js";
// Element factory in the shape satori expects: { type, props: { ...props, children } }.
function h(type, props, ...children) {
  return { type, key: null, props: { ...props, children: children.length <= 1 ? children[0] : children } };
}

export const config = { runtime: "edge" };
// The site's own font, photograph and mark, from the same deployment.
const ASSETS = {
  medium: "/fonts/hanken-grotesk-500.woff",
  bold: "/fonts/hanken-grotesk-700.woff",
  sky: "/sky/share.jpg",
  mark: "/capitol-logo.svg"
};
// Link-preview crawlers give up on an image after a few seconds, so every slow
// step has a budget: a slow database answer renders the generic card, and slow
// assets or any other failure redirect to the static Capitol image. Neither
// fallback is cached for long, so the next crawl gets the real card.
export const DATA_TIMEOUT_MS = 2500;
export const FONT_TIMEOUT_MS = 3e3;
export const DRAW_TIMEOUT_MS = 5e3;
export const CACHE_OK = "public, s-maxage=86400, stale-while-revalidate=604800";
export const CACHE_FALLBACK = "public, s-maxage=300";
const STATIC_IMAGE = "/congress.jpg";
function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
const FONT = "Hanken Grotesk";
let assetCache = null;
async function loadAssets(origin) {
  if (assetCache) return assetCache;
  // A wrong file with a 200 (an HTML error page, say) must not be kept, or
  // every later card on this instance would fail with it.
  const load = (path) => fetch(new URL(path, origin)).then(async (r) => {
    if (!r.ok) throw new Error(`${path} ${r.status}`);
    const data = await r.arrayBuffer();
    if (!startsRight(path, new Uint8Array(data, 0, Math.min(4, data.byteLength)))) throw new Error(`${path} is not the file expected`);
    return data;
  });
  const [medium, bold, sky, mark] = await Promise.all([ASSETS.medium, ASSETS.bold, ASSETS.sky, ASSETS.mark].map(load));
  assetCache = {
    fonts: [
      { name: FONT, data: medium, style: "normal", weight: 500 },
      { name: FONT, data: bold, style: "normal", weight: 700 }
    ],
    sky,
    mark: `data:image/svg+xml;base64,${toBase64(mark)}`
  };
  return assetCache;
}
const FIRST_BYTES = { woff: "wOFF", jpg: "\xFF\xD8\xFF", svg: "<svg" };
const startsRight = (path, bytes) => String.fromCharCode(...bytes).startsWith(FIRST_BYTES[path.split(".").pop()]);
function toBase64(buffer) {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

// Every card is the site's own sky: white words on the left, the dome on the
// right (public/sky/share.jpg). The words keep to a 760px column so they never
// run over the building. Nothing on a card is smaller than 26px: a preview is
// shown at about half this size.
const COLUMN = 760;
const box = (style, ...children) => h("div", { style: { display: "flex", ...style } }, ...children);
function card({ sky, mark }, ...children) {
  return box(
    { position: "relative", width: "100%", height: "100%", background: "#00479F", color: "#FFFFFF", fontFamily: FONT, fontWeight: 500 },
    h("img", { src: sky, width: 1200, height: 630, style: { position: "absolute", top: 0, left: 0 } }),
    box(
      { position: "relative", flexDirection: "column", width: "100%", height: "100%", padding: "52px 64px 56px" },
      box(
        { alignItems: "center", fontSize: 34, fontWeight: 700, letterSpacing: -1 },
        h("img", { src: mark, width: 62, height: 34, style: { marginRight: 16 } }),
        "BallotWatch"
      ),
      ...children
    )
  );
}
// A long name or title steps down in size instead of being cut short.
const sizeFor = (text, steps) => (steps.find(([max]) => text.length <= max) || steps[steps.length - 1])[1];
const headline = (text, steps) => box(
  { width: COLUMN, fontSize: sizeFor(text, steps), fontWeight: 700, lineHeight: 1, letterSpacing: -sizeFor(text, steps) * 0.045 },
  text
);
const figure = (value, label) => box(
  { alignItems: "flex-end", marginRight: 30 },
  box({ fontSize: 90, fontWeight: 700, lineHeight: 0.86, letterSpacing: -4.5 }, String(value)),
  box({ marginLeft: 12, fontSize: 32, fontWeight: 700, lineHeight: 1 }, label)
);
const line = (text, style) => box({ width: COLUMN, fontSize: 30, lineHeight: 1.3, ...style }, text);

export function renderFallback(assets) {
  return card(
    assets,
    box({ marginTop: "auto", width: 800, flexDirection: "column", fontSize: 118, fontWeight: 700, lineHeight: 0.94, letterSpacing: -6 }, box({}, "Congress,"), box({}, "In Plain English.")),
    line("How every member voted, from the official record.", { marginTop: 32 })
  );
}
export function renderCard(assets, data) {
  const { bill, parsed, tally, question, summary, summary_source: source } = data;
  const title = clampWords(String(bill.title || "").replace(/,? and for other purposes\.?$/i, ""), 150);
  // A bill that has been voted on shows the count; one that has not shows what it does.
  // With these lengths and sizes no title runs into the last lines (10,772 bills measured in December 2026).
  const oneLiner = !tally && title.length <= 70 ? clampWords(summary, title.length <= 28 ? 130 : 90) : "";
  const chamber = tally?.chamber === "HOUSE" ? "House" : tally?.chamber === "SENATE" ? "Senate" : "";
  const introduced = bill.introduced_at ? `Introduced ${sentenceDate(formatDate(bill.introduced_at))}` : "No votes yet";
  const facts = tally
    ? [question ? clampWords(question, 58) : "", [chamber, sentenceDate(tally.date)].filter(Boolean).join(" \xB7 ")]
    : [oneLiner && source !== "crs" ? "Written by AI from the bill\u2019s official text" : "", [bill.policy_area, introduced].filter(Boolean).join(" \xB7 ")];
  return card(
    assets,
    line(`${formatBillNumber(parsed)} \xB7 ${congressOrdinal(parsed.congress)} Congress`, { marginTop: 44 }),
    box({ marginTop: 14 }, headline(title, oneLiner ? [[28, 76], [46, 62], [70, 50]] : [[36, 76], [70, 62], [110, 50], [150, 42]])),
    oneLiner ? line(oneLiner, { marginTop: 20 }) : null,
    box(
      { marginTop: "auto", flexDirection: "column" },
      tally ? box({ marginBottom: 20 }, figure(tally.yea, "Yes"), figure(tally.nay, "No")) : null,
      ...facts.filter(Boolean).map((fact) => line(fact, { fontSize: 27 }))
    )
  );
}
// Cut at a word, never inside one.
const clampWords = (text, max) => {
  const cut = clamp(text, max);
  return cut.endsWith("\u2026") && cut !== text ? `${cut.slice(0, -1).replace(/[\s,;]*\s\S*$/, "")}\u2026` : cut;
};
// "Record in 60 seconds" share image. Same template for every member: name,
// party, seat and this Congress's vote counts. No adjectives, no scores, and
// nothing from campaign-finance data.
const PARTY = { D: "Democrat", R: "Republican", I: "Independent" };
export function renderRecordCard(assets, r) {
  const s = r.stats;
  const place = `${STATE_NAMES[r.state] || r.state}${r.chamber === "house" && r.district ? ` district ${r.district}` : ""}`;
  const seat = [PARTY[partyLetter(r.party)], recordSeatTitle(r) || (r.chamber === "senate" ? "Senate" : "House"), place].filter(Boolean).join(" \xB7 ");
  const updated = r.updatedAt ? `Data through ${sentenceDate(formatDate(r.updatedAt))}` : "";
  const name = clamp(r.name, 40);
  return card(
    assets,
    box({ marginTop: 56 }, headline(name, [[12, 112], [18, 96], [26, 84], [40, 66]])),
    line(seat, { marginTop: 20, fontSize: 32 }),
    box(
      { marginTop: "auto", flexDirection: "column" },
      s ? box({}, figure(s.yea, "Yes"), figure(s.nay, "No"), figure(s.notVoting, "Not voting")) : line("No vote totals yet this Congress", { fontWeight: 700 }),
      s ? line(`Voted on ${s.cast} of ${s.total} roll calls in the ${congressOrdinal(s.congress)} Congress`, { marginTop: 20, fontSize: 27 }) : null,
      updated ? line(updated, { fontSize: 27 }) : null
    )
  );
}
export default async function handler(request) {
  const began = new Date();
  let url;
  try {
    url = new URL(request.url);
    const assets = await withTimeout(loadAssets(url.origin), FONT_TIMEOUT_MS, "assets");
    let element;
    let cache = CACHE_OK;
    const kind = url.searchParams.get("kind");
    if (kind === "record" || kind === "member") {
      const memberId = parseMemberSegment(url.searchParams.get("id"))?.id || null;
      const record = await withTimeout(fetchRecordCardData(memberId), DATA_TIMEOUT_MS, "record").catch((err) => {
        console.error("[og] record data:", err.message);
        return void 0;
      });
      element = record ? renderRecordCard(assets, record) : renderFallback(assets);
      cache = record ? CACHE_OK : CACHE_FALLBACK;
    } else {
      const billId = url.searchParams.get("bill");
      const data = billId ? await withTimeout(fetchCardData(billId), DATA_TIMEOUT_MS, "bill") : null;
      element = data ? renderCard(assets, data) : renderFallback(assets);
      cache = data ? CACHE_OK : CACHE_FALLBACK;
    }
    // Drawn in full before answering, so a card that cannot be drawn becomes
    // the static picture below instead of a broken image kept for a day.
    const image = await withTimeout(new ImageResponse(element, {
      width: 1200,
      height: 630,
      fonts: assets.fonts
    }).arrayBuffer(), DRAW_TIMEOUT_MS, "drawing");
    if (!image.byteLength) throw new Error("empty image");
    return new Response(image, { status: 200, headers: { "content-type": "image/png", "cache-control": withinCongress(cache, new Date(), began) } });
  } catch (err) {
    console.error("[og] render failed:", err.message);
    assetCache = null;
    const location = url ? new URL(STATIC_IMAGE, url.origin).toString() : STATIC_IMAGE;
    return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": "no-store" } });
  }
}
