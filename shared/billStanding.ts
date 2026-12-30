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
 * Where a bill stands by all its steps. `isEnrolled`: there is a text called "Enrolled Bill", which is what both chambers
 * passed, word for word. Without one, the second chamber has changed the bill, or that text is still to come.
 */
function statusBySteps(lastAction: Text, actions: BillAction[], isEnrolled: boolean): BillStatus {
  if (actions.some(({ text }) => lastActionStatus(text) === 'law')) return 'law';
  // It stays vetoed until both chambers have passed it again. The record calls it a law on that day.
  if (actions.some(({ text }) => words(text)('vetoed by president'))) return 'vetoed';
  if (words(lastAction)('presented to president')) return 'both';
  if (deriveLegislativeStage(lastAction) === 'dead') return 'failed';
  const last = lastActionStatus(lastAction);
  if (last === 'both' || isEnrolled) return 'both';
  if (last === 'passedHouse' || last === 'passedSenate') return last;
  // Referral to the second chamber does not undo passage in the first.
  const chamber = actions.map(passedBy).find(Boolean);
  if (chamber) return chamber === 'House' ? 'passedHouse' : 'passedSenate';
  // The last step can be a report that was filed late, or a hearing on a bill that has left the committee.
  const hasLeft = actions.map(isInCommittee).find((is) => is !== null) === false;
  return last === 'reportFiled' || (last === 'committee' && hasLeft) ? 'progress' : last;
}

/**
 * Who has to act now: a chamber that has not voted yet, or has to vote again because the second one has changed the bill, or
 * the President.
 */
function nextToAct(status: BillStatus, type: string, title: Text, lastAction: Text, actions: BillAction[]): Chamber | 'President' | null {
  if (['hres', 'sres'].includes(type)) return null;
  const haveBothVoted = new Set(actions.map(votedBy).filter(Boolean)).size === 2;
  // The President has no part in a concurrent resolution, nor in an amendment to the Constitution: the states vote on that.
  const isAmendment = type.endsWith('jres') && /\bproposing .*\bamendments? to the constitution\b/i.test(title ?? '');
  if (status === 'both') return haveBothVoted && !isAmendment && !type.endsWith('conres') ? 'President' : null;
  if (status !== 'passedHouse' && status !== 'passedSenate') return null;

  const last = actions.find(votedBy);
  const chamber = last && passedBy(last);
  // The House returned S.J. Res. 3 to the Senate without a vote.
  if (!chamber || /\breturned to (the )?(house|senate)\b/i.test(lastAction ?? '')) return null;
  const isSentBack = chamber !== (type.startsWith('h') ? 'House' : 'Senate') && /\b(as amended|with (an )?amendments?)\b/i.test(last.text ?? '');
  if (haveBothVoted && !isSentBack) return null;
  return chamber === 'House' ? 'Senate' : 'House';
}

/**
 * A bill's status, and who has to act now. `type` is hr, s, hjres, sres and so on. `isOver`: the Congress of the bill has ended.
 *
 * The bill, with its last action, and its steps come in answers of their own. One of the two can be older, and now and then
 * Congress takes back a step that was wrong (H.R. 2280 in December 2026). Congress.gov says in both how many steps there were:
 * `countInBill` and `count`. Only when the numbers agree, all the steps are here and the last action is among them, do the
 * steps decide. Otherwise the last action speaks for itself, as in a list of bills.
 */
export function billStanding({ type, title, lastAction, countInBill, actions, count, isEnrolled, isOver }: {
  type: string; title: Text; lastAction: Text; countInBill?: number; actions: BillAction[]; count: number; isEnrolled: boolean; isOver: boolean;
}): { status: BillStatus; next: Chamber | 'President' | null } {
  if (actions.length === count && count === countInBill && actions.some(({ text }) => text?.trim() === lastAction?.trim())) {
    const status = statusBySteps(lastAction, actions, isEnrolled);
    return { status, next: isOver ? null : nextToAct(status, type, title, lastAction, actions) };
  }
  const status = lastActionStatus(lastAction);
  // "Ordered to be Reported by Voice Vote." The report can be the very step that is missing.
  return { status: status === 'committee' && !words(lastAction)('committee') ? 'progress' : status, next: null };
}
