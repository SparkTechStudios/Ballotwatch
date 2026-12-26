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

export interface CommitteeItem {
  systemCode?: string | null;
  name?: string | null;
  chamber?: string | null;
  activities?: CommitteeActivity[];
  subcommittees?: Array<{ systemCode?: string | null; name?: string | null; activities?: CommitteeActivity[] }>;
}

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

/**
 * When the bill was sent to a committee, and the last thing that happened to it
 * there. A committee that sent back a bill can get it again. One that wrote the
 * bill itself was never sent it: its first day counts.
 *
 * Null when nothing in the list moved the bill. Some 230 committees of the 119th
 * Congress held a hearing on a bill, or wrote a letter about it, and never had it.
 * Without any list there is nothing to say about the day or the last step.
 *
 * The day is the one in Washington. In December 2026 the UTC day was another one
 * for 402 of 34,459 entries, and never the day in the bill's own history.
 */
function whatHappened(activities: CommitteeActivity[] = []) {
  if (!activities.length) return { referred_at: null, activity_type: null, steps: [] };
  const newestFirst = [...activities].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  const steps = newestFirst.flatMap((a) => activityType(a.name) ?? []);
  if (!steps.length) return null;
  const dated = newestFirst.filter((a) => a.date);
  const sent = dated.filter((a) => /^referred/i.test(a.name ?? '')).at(-1) ?? dated.at(-1);
  return { referred_at: sent ? washingtonDate(new Date(sent.date!)) as string : null, activity_type: steps[0], steps };
}

/** One row for each committee that had the bill, and one for each such subcommittee, with all its steps, the last one first. */
export function committeeRoutings(billId: string, committees: CommitteeItem[]): Array<BillCommitteeRouting & { steps: string[] }> {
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
    const parts = (c.subcommittees ?? []).filter((s) => s.systemCode).map((s) => ({
      ...committee, subcommittee_code: s.systemCode!.toUpperCase(), subcommittee_name: s.name ?? null, activities: s.activities,
    }));
    return [{ ...committee, activities: c.activities }, ...parts].flatMap(({ activities, ...row }) => {
      const happened = whatHappened(activities);
      return happened ? [{ ...row, ...happened }] : [];
    });
  });
}

export interface CosponsorItem {
  bioguideId?: string | null;
  sponsorshipDate?: string | null;
  sponsorshipWithdrawnDate?: string | null;
}

/** One row per member. Whoever withdrew and signed on again is listed twice, and the last time counts. */
export function cosponsorRows(billId: string, cosponsors: CosponsorItem[]): BillCosponsor[] {
  const rows = new Map<string, BillCosponsor>();
  for (const { bioguideId, sponsorshipDate, sponsorshipWithdrawnDate } of cosponsors) {
    if (!bioguideId) continue;
    const before = rows.get(bioguideId);
    if (before && (sponsorshipDate ?? '') < (before.cosponsored_at ?? '')) continue;
    rows.set(bioguideId, { bill_id: billId, bioguide_id: bioguideId, cosponsored_at: sponsorshipDate ?? null, withdrawn_at: sponsorshipWithdrawnDate ?? null });
  }
  return [...rows.values()];
}
