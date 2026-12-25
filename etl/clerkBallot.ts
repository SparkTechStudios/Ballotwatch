/**
 * The House Clerk's record of one election of the Speaker: who each member
 * named, and the Clerk's own totals. The importer (extractHouseVotes.ts)
 * checks a ballot against it before anything is stored, and
 * repairSpeakerBallots.ts puts the names back from it.
 */

import type { VotePosition } from './types.js';
import { normalizeMemberVote } from './utils.js';
// @ts-ignore -- untyped JS module
import { parseRollCallId, sessionYear } from '../api/_lib/rollCallResult.js';
// @ts-ignore -- untyped JS module
import { isNamedBallot } from '../shared/namedBallot.js';

export type Answer = { position: VotePosition; candidate: string | null };

/** The person named, or the plain answer: the words the Clerk's totals use. */
export const answerWord = (answer: { position: string; candidate?: string | null }): string =>
  answer.candidate ?? answer.position;

export interface OfficialBallot {
  id: string;
  question: string;
  /** The Clerk's printed totals, by candidate, Present and Not Voting. */
  totals: Map<string, number>;
  answers: Map<string, Answer>;
}

/** clerk.house.gov/evs/2025/roll002.xml */
export function clerkXmlUrl(rollCallId: string): string | null {
  const p = parseRollCallId(rollCallId);
  const year = p?.chamberKey === 'house' ? sessionYear(p.congress, p.session) : null;
  return year ? `https://clerk.house.gov/evs/${year}/roll${String(p.roll).padStart(3, '0')}.xml` : null;
}

/** How often each answer was given. */
export function countAnswers(answers: Iterable<{ position: string; candidate?: string | null }>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const answer of answers) counts.set(answerWord(answer), (counts.get(answerWord(answer)) ?? 0) + 1);
  return counts;
}

/** "Emmer: total 1, listed 0" for every answer whose count is off, or ''. */
export function countsThatDiffer(totals: Map<string, number>, listed: Map<string, number>): string {
  return [...new Set([...totals.keys(), ...listed.keys()])]
    .filter((word) => (totals.get(word) ?? 0) !== (listed.get(word) ?? 0))
    .map((word) => `${word}: total ${totals.get(word) ?? 0}, listed ${listed.get(word) ?? 0}`)
    .join('; ');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** The words of an XML element, as a reader sees them. */
export const xmlText = (s: string | undefined): string =>
  (s ?? '')
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name])
    .trim();
const tag = (xml: string, name: string): string => xmlText(new RegExp(`<${name}[^>]*>([^<]*)</${name}>`).exec(xml)?.[1]);

/** Reads one ballot from the Clerk's XML. Throws when it is not the ballot asked for, or does not add up. */
export function parseClerkBallot(xml: string, rollCallId: string): OfficialBallot {
  const p = parseRollCallId(rollCallId);
  const question = tag(xml, 'vote-question');
  const found = `congress ${tag(xml, 'congress')}, session ${tag(xml, 'session')}, roll ${tag(xml, 'rollcall-num')}`;
  if (!p || Number(tag(xml, 'congress')) !== p.congress || parseInt(tag(xml, 'session'), 10) !== p.session || Number(tag(xml, 'rollcall-num')) !== p.roll) {
    throw new Error(`${rollCallId}: the Clerk's file is for another vote (${found})`);
  }
  if (!isNamedBallot(question)) throw new Error(`${rollCallId}: the Clerk's question is "${question}", not an election of the Speaker`);

  const totals = new Map<string, number>();
  for (const [, block] of xml.matchAll(/<totals-by-candidate>([\s\S]*?)<\/totals-by-candidate>/g)) {
    const candidate = tag(block, 'candidate');
    const total = tag(block, 'candidate-total');
    // Two people can share a printed name only by mistake: never add or drop one quietly.
    if (totals.has(candidate)) throw new Error(`${rollCallId}: the Clerk's totals name "${candidate}" twice`);
    if (!candidate || !/^\d+$/.test(total)) throw new Error(`${rollCallId}: the Clerk's totals have a line that cannot be read ("${candidate}", "${total}")`);
    totals.set(candidate, Number(total));
  }

  const answers = new Map<string, Answer>();
  for (const [, block] of xml.matchAll(/<recorded-vote>([\s\S]*?)<\/recorded-vote>/g)) {
    const member = /name-id="([A-Z]\d{6})"/.exec(block)?.[1];
    if (!member) throw new Error(`${rollCallId}: a member in the Clerk's list has no Bioguide ID`);
    if (answers.has(member)) throw new Error(`${rollCallId}: ${member} is in the Clerk's list twice`);
    const answer = normalizeMemberVote(tag(block, 'vote'), question);
    if (!answer) throw new Error(`${rollCallId}: ${member} has no answer in the Clerk's list`);
    answers.set(member, answer);
  }

  const off = countsThatDiffer(totals, countAnswers(answers.values()));
  if (!answers.size || !totals.size || off) {
    throw new Error(`${rollCallId}: the Clerk's list does not add up to its totals (${off || 'nothing listed'})`);
  }
  return { id: rollCallId, question, totals, answers };
}

export async function fetchClerkXml(rollCallId: string, fetcher: typeof fetch = fetch, timeoutMs = 10_000): Promise<string> {
  const url = clerkXmlUrl(rollCallId);
  if (!url) throw new Error(`${rollCallId}: no House Clerk record for this id`);
  const res = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`${rollCallId}: ${url} answered ${res.status}`);
  return res.text();
}
