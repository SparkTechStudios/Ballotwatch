/**
 * Congress's own bulk files of bills: https://www.govinfo.gov/bulkdata/BILLSTATUS
 *
 * One zip per Congress and type of bill, eight in all, with one XML file per
 * bill. Free, no key. The Government Publishing Office makes them several times a
 * day from the data behind Congress.gov. The newest bills are missing for some
 * hours, and on December 26, 2026 the record of 180 bills was behind, half of them
 * by two months or more.
 * For the 119th Congress they were 58 MB that month, 267 MB unpacked.
 *
 * billsIn() hands out one bill at a time and unpacks one at a time.
 */

import { crc32, inflateRawSync } from 'node:zlib';
import { deriveLegislativeStage } from '../../shared/legislativeStage.js';
import { committeeRoutings, cosponsorRows, isWholeBill, isWholeCommittee, isWholeCosponsor, lastChange } from '../billRows.js';
import { xmlText } from '../clerkBallot.js';
import type { BillCosponsor } from '../types.js';
import { generateBillId, retry, type BillType } from '../utils.js';

/** What the files say about one bill. Null where they say nothing. */
export interface BillFacts {
  id: string;
  /** When Congress last changed this record or the bill's text, in milliseconds. */
  updated: number;
  title: string;
  introduced_at: string | null;
  policy_area: string | null;
  sponsor_bioguide_id: string | null;
  sponsor_name: string | null;
  sponsor_party: string | null;
  sponsor_state: string | null;
  legislative_stage: string;
  cosponsors: BillCosponsor[];
  routings: ReturnType<typeof committeeRoutings>;
  /** Whether the record leaves nothing open that we take from it. If it does, the API is asked for the bill too. */
  whole: boolean;
}

// The largest file, 35 MB, takes a few seconds.
const FILE_TIMEOUT_MS = 120_000;

/** The zip with every bill of one type, or null when there is none (yet). */
export async function fetchBillFile(
  congress: number,
  type: BillType,
  { fetchFile = fetch, deadline = Number.POSITIVE_INFINITY }: { fetchFile?: typeof fetch; deadline?: number } = {},
): Promise<Buffer | null> {
  const name = `BILLSTATUS-${congress}-${type}.zip`;
  return retry(async () => {
    const response = await fetchFile(`https://www.govinfo.gov/bulkdata/BILLSTATUS/${congress}/${type}/${name}`, {
      signal: AbortSignal.timeout(FILE_TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }, 3, 1000, () => Date.now() < deadline);
}

// =============================================================================
// THE ZIP
// =============================================================================

const END_OF_LIST = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const ENTRY = 0x02014b50;

/** The files in a zip, one at a time. Throws when the zip is cut off or damaged. */
function* unzip(zip: Buffer): Generator<{ name: string; xml: string }> {
  // The list of what is inside comes last, so a download that stopped early has none.
  const end = zip.lastIndexOf(END_OF_LIST);
  if (end < 0 || end + 22 > zip.length) throw new Error('the file is cut off, or no zip');
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || zip.readUInt32LE(at) !== ENTRY) throw new Error('the list of what is in the zip is damaged');
    const method = zip.readUInt16LE(at + 10);
    const packed = zip.readUInt32LE(at + 20);
    const name = zip.toString('utf8', at + 46, at + 46 + zip.readUInt16LE(at + 28));
    const header = zip.readUInt32LE(at + 42);
    const start = header + 30 + zip.readUInt16LE(header + 26) + zip.readUInt16LE(header + 28);
    const body = zip.subarray(start, start + packed);
    const data = method === 8 ? inflateRawSync(body) : body;
    if (data.length !== zip.readUInt32LE(at + 24) || crc32(data) !== zip.readUInt32LE(at + 16)) throw new Error(`${name} is damaged`);
    yield { name, xml: data.toString('utf8') };
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
}

// =============================================================================
// THE XML
// =============================================================================

interface Element { name: string; text: string; children: Element[] }

const XML = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<[?!][^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)[^>]*?(\/?)>|([^<]+)/g;

/**
 * A bill's XML as a tree. The other XML we read (the Clerk's, the Senate's) is
 * flat enough for one search per word. Here a bill's own <title>, <committees>
 * and <latestAction> stand beside those of its related bills and amendments.
 */
function readXml(xml: string): Element {
  const root: Element = { name: '', text: '', children: [] };
  const open = [root];
  for (const [, cdata, close, name, empty, text] of xml.matchAll(XML)) {
    const here = open[open.length - 1];
    if (text !== undefined) here.text += text;
    else if (cdata !== undefined) here.text += cdata.replace(/&/g, '&amp;');
    else if (close !== undefined) {
      if (here.name !== close) throw new Error(`</${close}> closes <${here.name}>`);
      open.pop();
    } else if (name !== undefined) {
      const element: Element = { name, text: '', children: [] };
      here.children.push(element);
      if (!empty) open.push(element);
    }
  }
  if (open.length > 1) throw new Error(`<${open[open.length - 1].name}> is never closed`);
  return root;
}

const child = (e: Element | undefined, ...path: string[]): Element | undefined =>
  path.reduce<Element | undefined>((here, name) => here?.children.find((c) => c.name === name), e);
const value = (e: Element | undefined, ...path: string[]): string | null => xmlText(child(e, ...path)?.text) || null;
const items = (e: Element | undefined, name: string): Element[] => child(e, name)?.children.filter((c) => c.name === 'item') ?? [];

/** The day of a date. Throws when there is no such day, because the database would refuse it in the middle of a write. */
function day(date: string | null): string | null {
  if (!date) return null;
  const text = date.slice(0, 10);
  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) throw new Error(`"${date}" is no day`);
  return text;
}
const activities = (e: Element) => items(e, 'activities').map((a) => {
  const date = value(a, 'date');
  day(date); // that it exists; which day it was in Washington is for billRows.ts to say
  return { name: value(a, 'name'), date };
});

const stageAfter = (step: Element | undefined) => deriveLegislativeStage(value(step, 'text'));

/** The facts of one bill. Throws when it is not a bill of this Congress and type. */
export function factsOf(xml: string, congress: number, type: BillType): BillFacts {
  const bill = child(readXml(xml), 'billStatus', 'bill');
  const is = `${value(bill, 'congress')} ${value(bill, 'type')?.toLowerCase()}`;
  if (bill && is !== `${congress} ${type}`) throw new WrongFile(`it holds a bill of "${is}", not of "${congress} ${type}"`);
  // <title> is now and then an older official title. The one Congress.gov shows is listed among <titles>.
  const shown = items(bill, 'titles').find((t) => value(t, 'titleType') === 'Display Title');
  const title = value(shown, 'title') ?? value(bill, 'title');
  const number = Number(value(bill, 'number'));
  const updated = lastChange(value(bill, 'updateDate'), value(bill, 'updateDateIncludingText'));
  if (!number || !title || !updated) throw new Error('it has no number, no title or no date of its last change');
  const id = generateBillId(congress, type, number);
  const introducedDate = day(value(bill, 'introducedDate'));
  const [sponsor] = items(bill, 'sponsors').map((s) => ({ bioguideId: value(s, 'bioguideId'), fullName: value(s, 'fullName'), party: value(s, 'party'), state: value(s, 'state') }));
  const cosponsors = items(bill, 'cosponsors').map((c) => ({
    bioguideId: value(c, 'bioguideId'),
    sponsorshipDate: day(value(c, 'sponsorshipDate')),
    sponsorshipWithdrawnDate: day(value(c, 'sponsorshipWithdrawnDate')),
  }));
  const committee = (e: Element) => ({ systemCode: value(e, 'systemCode'), name: value(e, 'name'), activities: activities(e) });
  const committees = items(bill, 'committees').map((c) => ({ ...committee(c), chamber: value(c, 'chamber'), subcommittees: items(c, 'subcommittees').map(committee) }));
  // A copy: V8 cuts a string out of another by pointing into it, so a title alone
  // would keep the whole XML of its bill in memory.
  return structuredClone({
    id,
    updated,
    title,
    introduced_at: introducedDate,
    policy_area: value(bill, 'policyArea', 'name'),
    sponsor_bioguide_id: sponsor?.bioguideId ?? null,
    sponsor_name: sponsor?.fullName ?? null,
    sponsor_party: sponsor?.party ?? null,
    sponsor_state: sponsor?.state ?? null,
    // A law stays one, whatever is filed about it later (H.R. 1043). <laws> does not say it: Public Law 119-120 stands at
    // S. 766, which became it, and at H.R. 766, which never left its committee.
    legislative_stage: items(bill, 'actions').some((a) => stageAfter(a) === 'enacted') ? 'enacted' : stageAfter(child(bill, 'latestAction')),
    cosponsors: cosponsorRows(id, cosponsors, cosponsors.every(isWholeCosponsor)),
    routings: committeeRoutings(id, committees),
    whole: isWholeBill({ title, introducedDate, sponsors: [sponsor] }) && cosponsors.every(isWholeCosponsor) && committees.every(isWholeCommittee),
  });
}

class WrongFile extends Error {}

/** A bill that cannot be read is left out. More than this in one file, and it is the file, or its form is a new one. */
const MOST_UNREADABLE = 10;

/**
 * The bills in one of the eight files, one at a time. `unreadable` gets the names
 * of those that cannot be read. Throws when the file cannot be the right one.
 */
export function* billsIn(zip: Buffer, congress: number, type: BillType, unreadable: string[] = []): Generator<BillFacts> {
  const before = unreadable.length;
  let read = 0;
  let bare = 0;
  for (const { name, xml } of unzip(zip)) {
    let bill: BillFacts;
    try {
      bill = factsOf(xml, congress, type);
    } catch (error) {
      const why = `${name}: ${(error as Error).message}`;
      if (error instanceof WrongFile) throw new Error(why);
      if (unreadable.push(why) - before > MOST_UNREADABLE) throw new Error(`more than ${MOST_UNREADABLE} bills cannot be read, such as ${unreadable[before]}`);
      continue;
    }
    read += 1;
    if (!bill.sponsor_bioguide_id || !bill.introduced_at) bare += 1;
    yield bill;
  }
  // In December 2026 every bill had both.
  if (bare > Math.max(MOST_UNREADABLE, read / 10)) throw new Error(`${bare} of ${read} bills have no sponsor or no date: the files may have a new form`);
}
