/**
 * From a bill's lists of committees and cosponsors to the rows of
 * bill_committee_routings and bill_cosponsors.
 *
 * Congress.gov gives the same lists in its API (extractIntroducedBills.ts) and in
 * the bulk files (sources/billStatusFiles.ts). One rule for both, so that the
 * two never correct each other.
 */

import type { BillCommitteeRouting, BillCosponsor } from './types.js';
// @ts-ignore -- untyped JS module
import { washingtonDate } from '../shared/memberService.js';

export interface CommitteeActivity {
  name?: string | null;
  /** The moment, in UTC: "2026-12-12T03:22:07Z". */
  date?: string | null;
}

interface CommitteePart {
  systemCode?: string | null;
  name?: string | null;
  activities?: CommitteeActivity[];
}

export interface CommitteeItem extends CommitteePart {
  chamber?: string | null;
  subcommittees?: CommitteePart[];
}

/** An empty entry (null) is a step without its name and its day. */
const stepsOf = (part: CommitteePart): CommitteeActivity[] => (part.activities ?? []).map((a) => a ?? {});

/** Whether all of these fields are filled. */
export const has = <T extends object>(entry: T | null | undefined, ...fields: Array<keyof T>): boolean => fields.every((field) => entry?.[field]);

/**
 * Congress names a committee without any step when only a subcommittee of it held a hearing: S. 976, S. 1136,
 * S. 1809 and H.R. 471 in December 2026. The steps of the subcommittee say so.
 */
const isOnlyNamed = (c: CommitteeItem): boolean =>
  !c.activities?.length && Boolean(c.subcommittees?.length) && c.subcommittees!.every((s) => !whatHappened(stepsOf(s)));

/**
 * Whether an entry leaves nothing open that we take from it. In the files of December 2026 none of the 190,891
 * cosponsors and none of the 25,974 committees did. A bill with an open entry is asked for again.
 */
export const isWholeCosponsor = (c: CosponsorItem): boolean => has(c, 'bioguideId', 'sponsorshipDate');
export const isWholeCommittee = (c: CommitteeItem): boolean => has(c, 'chamber') && [c, ...(c.subcommittees ?? [])].every((part) => {
  const happened = whatHappened(stepsOf(part));
  return has(part, 'systemCode', 'name') && (!happened || has(happened, 'referred_at', 'activity_type') || (part === c && isOnlyNamed(c)));
});

/** Whether a record has what each of the 21,053 bills of December 2026 had. A policy area can be missing: 432 had none. */
export const isWholeBill = (bill: { title?: string | null; introducedDate?: string | null; sponsors?: Array<{ bioguideId?: string | null; fullName?: string | null; party?: string | null; state?: string | null }> } | null | undefined): boolean =>
  has(bill, 'title', 'introducedDate') && has(bill?.sponsors?.[0], 'bioguideId', 'fullName', 'party', 'state');

/**
 * When Congress last changed the record of a bill, or its text, in milliseconds, or 0.
 * The list of bills on Congress.gov has the day of the later one (listBills in
 * extractIntroducedBills.ts). For 642 of 21,053 bills in December 2026 that was the text.
 */
export const lastChange = (record?: string | null, text?: string | null): number =>
  Math.max(Date.parse(record ?? '') || 0, Date.parse(text ?? '') || 0);

/** That moment for a record that was read in part: half a millisecond less, so the same record is still new to us, and an older one is not. */
export const partOf = (change: number): number => Math.ceil(change) - 0.5;

/** The start of the day of a moment, in UTC. A record that changed on the day it was read can change again, and the list would show the same day: it counts as a part. */
export const dayOf = (moment: number): number => moment - (moment % 86_400_000);

/** Our word for what a committee did, or null for what says nothing about the bill's way: a hearing, a letter. */
function activityType(name: string | null | undefined): string | null {
  const lower = (name ?? '').toLowerCase();
  if (lower.startsWith('referred')) return 'referred_to';
  if (lower.includes('reported')) return 'reported_by';
  if (lower.includes('discharged')) return 'discharged_from';
  if (lower.includes('markup')) return 'markup';
  if (lower.includes('consideration')) return 'committee_consideration';
  return null;
}

/** The day of a step in Washington. In December 2026 the UTC day was another one for 402 of 34,459 steps, and never the day in the bill's own history. */
const dayOfStep = (a?: CommitteeActivity): string | null => (a?.date ? washingtonDate(new Date(a.date)) as string : null);

/**
 * When the bill was sent to a committee, and the last thing that happened to it
 * there. A committee that sent back a bill can get it again. One that wrote the
 * bill itself was never sent it: its first day counts.
 *
 * Null when the steps show that it never had the bill. Some 230 committees of the
 * 119th Congress held a hearing on a bill, or wrote a letter about it, and no more.
 *
 * Congress lists the steps newest first: in December 2026 it did so for all 28,323
 * committees and subcommittees. So a step without its day still has its place. One
 * without its name can be any, and what depends on it is null.
 */
function whatHappened(activities: CommitteeActivity[]): Pick<BillCommitteeRouting, 'referred_at' | 'activity_type'> | null {
  const newestFirst = activities.every((a) => a.date) ? [...activities].sort((a, b) => b.date!.localeCompare(a.date!)) : activities;
  const last = newestFirst.find((a) => !a.name || activityType(a.name));
  if (activities.length && !last) return null;
  const referral = newestFirst.map((a) => /^referred/i.test(a.name ?? '')).lastIndexOf(true);
  const sent = newestFirst.at(referral);
  // Before the first referral we can see there can be another. If we see none, any step can be it.
  const open = newestFirst.slice(referral + 1).some((a) => !a.name && a !== sent);
  return { referred_at: open ? null : dayOfStep(sent), activity_type: activityType(last?.name) };
}

/**
 * One row for each committee that had the bill, and one for each such subcommittee. Null is what the list leaves open.
 *
 * For a row we do not have yet, `guess` has what the import before December 2026 wrote: the day of the first entry in the
 * list, or that of the committee above it, and that it was sent there. It wrote no row for a committee with subcommittees.
 */
export function committeeRoutings(billId: string, committees: CommitteeItem[]): BillCommitteeRouting[] {
  return committees.flatMap((c) => {
    if (!c.systemCode) return [];
    const committee = {
      bill_id: billId,
      committee_code: c.systemCode.toUpperCase(),
      committee_name: c.name ?? null,
      subcommittee_code: null,
      subcommittee_name: null,
      chamber: c.chamber ?? null,
    };
    const guess = (part: CommitteePart) =>
      ({ guess: { referred_at: dayOfStep(stepsOf(part)[0]) ?? dayOfStep(stepsOf(c)[0]), activity_type: 'referred_to' } });
    const subcommittees = (c.subcommittees ?? []).flatMap((s) => {
      const happened = s.systemCode ? whatHappened(stepsOf(s)) : null;
      if (!happened) return [];
      return [{ ...committee, subcommittee_code: s.systemCode!.toUpperCase(), subcommittee_name: s.name ?? null, ...happened, ...(!has(happened, 'referred_at', 'activity_type') && guess(s)) }];
    });
    // Named for its subcommittee (isOnlyNamed), or the list lacks its steps, and no subcommittee shows that it had the bill.
    const onlyNamed = !c.activities?.length && c.subcommittees?.length && !subcommittees.some((s) => s.activity_type);
    const happened = onlyNamed ? null : whatHappened(stepsOf(c));
    if (!happened) return subcommittees;
    return [{ ...committee, ...happened, ...(!c.subcommittees?.length && !has(happened, 'referred_at', 'activity_type') && guess(c)) }, ...subcommittees];
  });
}

export interface CosponsorItem {
  bioguideId?: string | null;
  sponsorshipDate?: string | null;
  sponsorshipWithdrawnDate?: string | null;
}

/**
 * One row per member. Whoever withdrew and signed on again is listed twice, and the last time counts.
 *
 * A list that is not whole can be an old one, or end too early, or lack a day. What it does not have says
 * nothing: a row leaves out the day that is not there, and a member who is listed twice gets no row, as Senator
 * Warnock is on S. 1383. What is stored stays. Who has withdrawn and is listed once has withdrawn: of the 87 who
 * did in the 119th Congress, he alone signed on again.
 */
export function cosponsorRows(billId: string, cosponsors: CosponsorItem[], isWhole = true): BillCosponsor[] {
  const rows = new Map<string, BillCosponsor>();
  const twice = new Set<string>();
  const unknown = isWhole ? null : undefined;
  for (const { bioguideId, sponsorshipDate, sponsorshipWithdrawnDate } of cosponsors) {
    if (!bioguideId) continue;
    const before = rows.get(bioguideId);
    if (before) twice.add(bioguideId);
    if (before && (sponsorshipDate ?? '') < (before.cosponsored_at ?? '')) continue;
    rows.set(bioguideId, { bill_id: billId, bioguide_id: bioguideId, cosponsored_at: sponsorshipDate ?? unknown, withdrawn_at: sponsorshipWithdrawnDate ?? unknown });
  }
  return [...rows.values()].filter((row) => isWhole || !twice.has(row.bioguide_id));
}
