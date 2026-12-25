// The grace emails (decision 0022, third delivery): each hold of a grace is announced when it
// starts, when 14 days or less are left and when 3 days or less are left. A scan that comes late
// sends only the most urgent moment a hold has reached, once; a moment never goes after a later
// one. Only stored holds are announced (a natural expiry's once the grace scan stores it), only
// holds on whose end a forecast step falls (`graceHoldEndDrops`), and an unreadable grace never
// is: it holds everything and deletes nothing. Several holds due at once share one email.
import {
  GRACE_NOTICE_LEAD_MS,
  GRACE_NOTICE_MOMENTS,
  type GraceNoticeMark,
  GraceNoticeMarks,
  type GraceNoticeMoment,
  type GraceNoticePayload,
  type GraceSlot,
} from "@portifact/contracts";
import { expirySlot, graceHoldEndDrops, type OwnerPlanRecord, readGrace } from "./plans.ts";

/** A plan row with its grace emails' marks (`owner_plans.grace_notices`). */
export interface GraceNoticeRecord extends OwnerPlanRecord {
  graceNotices?: unknown;
}

/** One email to send: the hold, its moment, and the marks to store with it. */
export interface DueGraceNotice {
  slot: GraceSlot;
  moment: GraceNoticeMoment;
  /** The marks after this email: one per live hold that got one, this one included. */
  marks: GraceNoticeMark[];
}

/** How urgent a moment is: 0 for the start, 2 for the last three days. */
export function graceNoticeRank(moment: GraceNoticeMoment): number {
  return GRACE_NOTICE_MOMENTS.indexOf(moment);
}

/** The most urgent moment a hold has reached at `now`, or null once it ended. */
export function graceNoticeMoment(slot: GraceSlot, now: number): GraceNoticeMoment | null {
  const left = slot.until - now;
  if (left <= 0) return null;
  if (left <= GRACE_NOTICE_LEAD_MS.three_days) return "three_days";
  if (left <= GRACE_NOTICE_LEAD_MS.two_weeks) return "two_weeks";
  return "start";
}

/**
 * The stored marks, or none when the value does not read: at most one more email per hold, never
 * a failure. Accepts the column's text or an already parsed list.
 */
export function readGraceNotices(value: unknown): GraceNoticeMark[] {
  if (value === null || value === undefined) return [];
  let raw: unknown = value;
  if (typeof value === "string") {
    try {
      raw = JSON.parse(value);
    } catch {
      return [];
    }
  }
  const parsed = GraceNoticeMarks.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

/**
 * Whether two sets of dates are one hold's: what ties a mark and a job to their hold. No two holds
 * of an owner share both dates: each starts at its own drop, and a hold that waits gets a start no
 * other has (`freeStart`).
 */
const sameHold = (a: { from: number; until: number }, b: { from: number; until: number }) =>
  a.from === b.from && a.until === b.until;

/** The stored holds still running at `now` whose end lets something go; none if unreadable. */
function announcedSlots(record: OwnerPlanRecord, now: number): GraceSlot[] {
  const { slots, unreadable } = readGrace(record);
  if (unreadable) return [];
  return slots.filter((slot) => slot.until > now && graceHoldEndDrops(record, slot));
}

/** What the owner's grace emails need this run (`planGraceNotices`). */
export interface GraceNoticePlan {
  /** The one email to send, or null. */
  notice: { slot: GraceSlot; moment: GraceNoticeMoment } | null;
  /** The marks to store with it: one per live hold that got an email or is covered. */
  marks: GraceNoticeMark[];
  /** Whether the marks change (an email, or a covered hold to record), so a write is needed. */
  changed: boolean;
}

/**
 * What the grace emails need now. Every announced hold whose most urgent moment reached is later
 * than what it was told is due; when several are, one email goes, for the most urgent moment among
 * them (then the hold ending first), and each due hold is marked at its own moment with the same
 * token, since that one email lists every step of the forecast. A live hold whose end lets nothing
 * go is marked `covered` (no email) so the scan does not read it again until the holds change.
 */
export function planGraceNotices(
  record: GraceNoticeRecord,
  now: number,
  claim?: string,
): GraceNoticePlan {
  const { slots, unreadable } = readGrace(record);
  const stored = readGraceNotices(record.graceNotices);
  if (unreadable) return { notice: null, marks: stored, changed: false };
  const live = slots
    .filter((slot) => slot.until > now)
    .sort((a, b) => a.until - b.until || a.from - b.from);
  const markOf = (slot: GraceSlot) => stored.find((mark) => sameHold(mark, slot));
  const coveredNow = (mark: GraceNoticeMark | undefined) => mark?.covered === slots.length;
  const told = (slot: GraceSlot) => {
    const mark = markOf(slot);
    if (mark === undefined) return -1;
    if (mark.covered !== undefined) return coveredNow(mark) ? GRACE_NOTICE_MOMENTS.length : -1;
    return graceNoticeRank(mark.moment);
  };
  const due: { slot: GraceSlot; moment: GraceNoticeMoment }[] = [];
  const covered: GraceSlot[] = [];
  for (const slot of live) {
    if (!graceHoldEndDrops(record, slot)) {
      if (!coveredNow(markOf(slot))) covered.push(slot);
      continue;
    }
    const moment = graceNoticeMoment(slot, now);
    if (moment !== null && graceNoticeRank(moment) > told(slot)) due.push({ slot, moment });
  }
  const notice =
    [...due].sort((a, b) => graceNoticeRank(b.moment) - graceNoticeRank(a.moment))[0] ?? null;
  const marks = live.flatMap((slot): GraceNoticeMark[] => {
    const dueNow = due.find((entry) => entry.slot === slot);
    if (dueNow) {
      const { moment } = dueNow;
      const original = markOf(slot)?.original;
      return [
        {
          from: slot.from,
          until: slot.until,
          moment,
          ...(claim ? { claim } : {}),
          // Not given yet: only the job with this token gives it (`acceptedMarks`).
          ...(claim && moment === "three_days" ? { pending: now } : {}),
          ...(original === undefined ? {} : { original }),
        },
      ];
    }
    if (covered.includes(slot)) {
      return [{ from: slot.from, until: slot.until, moment: "three_days", covered: slots.length }];
    }
    const kept = markOf(slot);
    return kept ? [kept] : [];
  });
  return { notice, marks, changed: due.length > 0 || covered.length > 0 };
}

/**
 * The one email the owner is due now, with the marks to store, or null (`planGraceNotices`
 * without the covered holds' bookkeeping when no email goes).
 */
export function graceNoticeDue(
  record: GraceNoticeRecord,
  now: number,
  claim?: string,
): DueGraceNotice | null {
  const plan = planGraceNotices(record, now, claim);
  return plan.notice === null ? null : { ...plan.notice, marks: plan.marks };
}

/**
 * The marks once the provider accepted the email of the job with this token, or null when none of
 * them waits for it: its last warnings count as given, and the dates the holds had are forgotten.
 */
export function acceptedMarks(marks: GraceNoticeMark[], claim: string): GraceNoticeMark[] | null {
  const waits = (mark: GraceNoticeMark) => mark.pending !== undefined && mark.claim === claim;
  if (!marks.some(waits)) return null;
  return marks.map((mark) => {
    if (!waits(mark)) return mark;
    const { pending: _pending, original: _original, ...given } = mark;
    return given;
  });
}

/** A hold with this much left or less waits for its last warning while it is not given. */
export const GRACE_WAIT_LEFT_MS = 2 * 86_400_000;

/** How long a scheduled warning has to be accepted by the provider before its hold waits. */
export const GRACE_SEND_PATIENCE_MS = 6 * 60 * 60_000;

/**
 * Whether a hold's last warning was given, or is on its way with time to spare: scheduled less
 * than `GRACE_SEND_PATIENCE_MS` ago, with more than that left before the end.
 */
function warned(mark: GraceNoticeMark | undefined, slot: GraceSlot, now: number): boolean {
  if (mark?.moment !== "three_days" || mark.covered !== undefined) return false;
  if (mark.pending === undefined) return true;
  return now - mark.pending < GRACE_SEND_PATIENCE_MS && slot.until - now > GRACE_SEND_PATIENCE_MS;
}

/**
 * The most a hold waits over the date it had: data is not kept without end because an email
 * cannot be sent. Decided with the legal pages, which name the length of a grace.
 */
export const GRACE_WAIT_MAX_MS = 30 * 86_400_000;

/** What the holds about to end unannounced do (`graceWait`). */
export interface GraceWait {
  /** The holds and marks to store; null when none moves. */
  move: { slots: GraceSlot[]; marks: GraceNoticeMark[] } | null;
  /** The first end that comes without its last warning, its wait used up; null while none does. */
  unannounced: number | null;
}

/**
 * The first start from `from` on that no other hold ending at `until` has. Several holds may wait
 * for the same date, and by the same dates one would read the other's mark, and with it the date
 * that bounds the wait. A later start only makes a hold shorter than the longest it may be, so it
 * still reads and ends when it should.
 */
function freeStart(from: number, until: number, others: GraceSlot[]): number {
  let start = from;
  while (others.some((other) => sameHold(other, { from: start, until }))) start += 1;
  return start;
}

/**
 * Makes the holds about to end wait for their last warning while it is not given, whether the scan
 * cannot schedule it or the provider does not accept it (`warned`): a running hold with
 * `GRACE_WAIT_LEFT_MS` or less left, whose end lets something go, ends three days from `now`
 * instead, never later than `GRACE_WAIT_MAX_MS` over the date it had, which its mark keeps. Its
 * start moves by the same time, so it stays within the length a stored hold may have (a longer one
 * would not read, in the release before this one either). The scan then announces it with the date
 * it really ends. An unreadable grace needs nothing: it holds everything until the operator changes it.
 */
export function graceWait(record: GraceNoticeRecord, now: number): GraceWait {
  const { slots, unreadable } = readGrace(record);
  const wait: GraceWait = { move: null, unannounced: null };
  if (unreadable) return wait;
  let marks = readGraceNotices(record.graceNotices);
  let moved = false;
  const next = [...slots];
  // A plan's own expiry is a hold too, before the grace scan stored it.
  const unstored = expirySlot(record, now);
  for (const [index, slot] of slots.entries()) {
    if (slot.until <= now || slot.until - now > GRACE_WAIT_LEFT_MS) continue;
    const mark = marks.find((told) => sameHold(told, slot));
    if (warned(mark, slot, now) || !graceHoldEndDrops(record, slot)) continue;
    const original = mark?.original ?? slot.until;
    const limit = original + GRACE_WAIT_MAX_MS;
    const until = Math.min(now + GRACE_NOTICE_LEAD_MS.three_days, limit);
    if (until === limit) wait.unannounced = Math.min(limit, wait.unannounced ?? limit);
    if (until <= slot.until) continue;
    moved = true;
    const others = [...next.filter((other) => other !== slot), ...(unstored ? [unstored] : [])];
    const waiting = {
      ...slot,
      from: freeStart(slot.from + until - slot.until, until, others),
      until,
    };
    // A warning not given is due again, with the new date.
    const last = mark?.moment === "three_days" ? "two_weeks" : mark?.moment;
    const told = mark?.covered === undefined ? (last ?? "start") : "start";
    marks = [
      ...marks.filter((other) => other !== mark),
      { from: waiting.from, until, moment: told, original },
    ];
    next[index] = waiting;
  }
  if (moved) wait.move = { slots: next, marks };
  return wait;
}

/** What a `plan_grace_notice` job does when it runs (`graceNoticeCheck`). */
export type GraceNoticeCheck =
  { status: "send"; slot: GraceSlot } | { status: "wait" } | { status: "moot" };

/**
 * Whether a `plan_grace_notice` job sends when it runs: the grace still holds its hold, it still
 * ends on that date and that end still lets something go, the moment it carries is still the most
 * urgent it reached, and the owner's mark for the hold holds the job's token. A mark below the
 * job's moment (or none) means the mark has not landed yet (with a separate regional database the
 * job is written first): the job waits and runs again. Anything else makes it moot: the plan
 * granted again, `--no-grace`, a fold, a later hold covering it, a later moment due since, or a
 * mark with another token (a concurrent scan that won, or the next scan after a crash).
 */
export function graceNoticeCheck(
  record: GraceNoticeRecord | null,
  notice: GraceNoticePayload,
  now: number,
): GraceNoticeCheck {
  if (record === null) return { status: "moot" };
  const slot = announcedSlots(record, now).find((held) => sameHold(held, notice));
  if (slot === undefined || graceNoticeMoment(slot, now) !== notice.moment) {
    return { status: "moot" };
  }
  const mark = readGraceNotices(record.graceNotices).find((told) => sameHold(told, notice));
  if (mark?.moment === notice.moment && mark.claim === notice.claim)
    return { status: "send", slot };
  const landed =
    mark !== undefined &&
    mark.covered === undefined &&
    graceNoticeRank(mark.moment) >= graceNoticeRank(notice.moment);
  return landed ? { status: "moot" } : { status: "wait" };
}

/** `graceNoticeCheck` for a caller that only sends: the hold, or null. */
export function graceNoticeStillDue(
  record: GraceNoticeRecord | null,
  notice: GraceNoticePayload,
  now: number,
): GraceSlot | null {
  const check = graceNoticeCheck(record, notice, now);
  return check.status === "send" ? check.slot : null;
}
