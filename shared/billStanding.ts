/**
 * Where a bill stands, in the words of the official record. The iPhone app has the same rules
 * (`BillsStatus` and `BillPage` in ios/BallotWatch/Features/Bills).
 */
import { deriveLegislativeStage, isAboutItsRule } from './legislativeStage.js';

export type BillStatus =
  | 'law' | 'vetoed' | 'failed' | 'both' | 'passedHouse' | 'passedSenate' | 'reportFiled' | 'committee' | 'introduced' | 'progress';

/** One official step, as Congress.gov lists them, newest first. The Library of Congress gives the decisions a number. */
export interface BillAction {
  text?: string | null;
  actionDate?: string | null;
  actionCode?: string | null;
}

type Text = string | null | undefined;
type Chamber = 'House' | 'Senate';

const words = (text: Text) => {
  const lower = (text ?? '').toLowerCase();
  return (...some: string[]) => some.some((word) => lower.includes(word));
};

/**
 * Whether a committee has the bill after this step. Null when the step does not say, as with a hearing. "Ordered to be
 * reported" comes before the report, a subcommittee gives a bill back to its committee, and a referral with a deadline ("if
 * not reported by that day, the Committee be discharged") can be over.
 */
function isInCommittee({ text, actionCode }: BillAction): boolean | null {
  if (['1010', '5000', '5500', '14000', '14500', '14900'].includes(actionCode ?? '')) return false;
  const has = words(text);
  if (has('to be reported')) return true;
  if (has('reported', 'report filed', 'filed written report') || (has('discharged') && !has('subcommittee'))) return false;
  return has('referred') && has('committee') ? true : null;
}

/** What the last action says on its own. A list of bills has nothing else. */
export function lastActionStatus(lastAction: Text): BillStatus {
  const has = words(lastAction);
  if (isAboutItsRule(lastAction)) return 'progress';
  if (has('became public law', 'became private law', 'signed by president')) return 'law';
  if (has('presented to president') || (has('passed house') && has('passed senate'))) return 'both';
  if (has('passed house')) return 'passedHouse';
  if (has('passed senate')) return 'passedSenate';
  // A committee can file its report after the bill has become a law (H.R. 1043), so this says no more than it says.
  if (has('report filed', 'filed written report')) return 'reportFiled';
  if (has('committee', 'to be reported')) return isInCommittee({ text: lastAction }) === false ? 'progress' : 'committee';
  return has('introduced') ? 'introduced' : 'progress';
}

/** The chamber that passed the bill with this step. */
function passedBy({ text, actionCode }: BillAction): Chamber | null {
  if (actionCode === '8000') return 'House';
  if (actionCode === '17000') return 'Senate';
  const status = lastActionStatus(text);
  return status === 'passedHouse' ? 'House' : status === 'passedSenate' ? 'Senate' : null;
}

/** The chamber that voted with this step on the whole bill, or on what the other one changed in it. Also when it said no. */
function votedBy(action: BillAction): Chamber | null {
  if (['9000', '19500'].includes(action.actionCode ?? '')) return 'House';
  if (['18000', '20500'].includes(action.actionCode ?? '')) return 'Senate';
  return passedBy(action);
}

/**
 * `isEnrolled`: there is a text called "Enrolled Bill", which is what both chambers passed, word for word. Without one, the
 * second chamber has changed the bill, or that text is still to come.
 */
function statusOf(lastAction: Text, actions: BillAction[], isEnrolled: boolean): BillStatus {
  const last = lastActionStatus(lastAction);
  if (last === 'law' || actions.some(({ text }) => lastActionStatus(text) === 'law')) return 'law';
  // It stays vetoed until both chambers have passed it again. The record calls it a law on that day.
  if (actions.some(({ text, actionCode }) => actionCode === '31000' || words(text)('vetoed by president'))) return 'vetoed';
  if (words(lastAction)('presented to president')) return 'both';
  if (deriveLegislativeStage(lastAction) === 'dead') return 'failed';
  if (last === 'both' || isEnrolled) return 'both';
  if (last === 'passedHouse' || last === 'passedSenate') return last;
  // Referral to the second chamber does not undo passage in the first.
  const chamber = actions.map(passedBy).find(Boolean);
  if (chamber) return chamber === 'House' ? 'passedHouse' : 'passedSenate';
  // The last step can be a hearing on a bill that has left the committee.
  return last === 'committee' && actions.map(isInCommittee).find((is) => is !== null) === false ? 'progress' : last;
}

/**
 * A bill's status, and who has to act now: a chamber that has not voted yet, or has to vote again because the second one has
 * changed the bill, or the President. That takes every step, because one that is missing can be the very step that comes
 * next, and a Congress that is not over (`isOver`). `type` is hr, s, hjres, sres and so on.
 */
export function billStanding({ type, lastAction, actions, hasAllActions, isEnrolled, isOver }: {
  type: string; lastAction: BillAction | null | undefined; actions: BillAction[]; hasAllActions: boolean; isEnrolled: boolean; isOver: boolean;
}): { status: BillStatus; next: Chamber | 'President' | null } {
  // The two come in answers of their own, and one can be older. The steps are not when they know the last action, by its words
  // and its day: S. 4668 has the same words on October 5 and on December 21, and the votes that decided are between them.
  const areNewer = !lastAction?.text
    || actions.some(({ text, actionDate }) => text?.trim() === lastAction.text?.trim() && actionDate === lastAction.actionDate);
  const latest = (areNewer && actions[0]?.text) || lastAction?.text;
  const known = statusOf(latest, actions, isEnrolled);
  const hasEveryStep = hasAllActions && areNewer;
  const status = known === 'reportFiled' && hasEveryStep ? 'progress' : known;
  const said = (next: Chamber | 'President' | null) => ({ status, next });
  if (!hasEveryStep || isOver || ['hres', 'sres'].includes(type)) return said(null);
  if (status === 'both') return said(['hconres', 'sconres'].includes(type) ? null : 'President');
  if (status !== 'passedHouse' && status !== 'passedSenate') return said(null);

  const last = actions.find(votedBy);
  const chamber = last && passedBy(last);
  // The House returned S.J. Res. 3 to the Senate without a vote.
  if (!chamber || words(latest)('returned to the house', 'returned to the senate')) return said(null);
  const isSentBack = chamber !== (type.startsWith('h') ? 'House' : 'Senate') && /\b(as amended|with (an )?amendments?)\b/i.test(last.text ?? '');
  if (!isSentBack && actions.some((action) => votedBy(action) && votedBy(action) !== chamber)) return said(null);
  return said(chamber === 'House' ? 'Senate' : 'House');
}
