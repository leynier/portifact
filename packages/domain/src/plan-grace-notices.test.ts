import {
  GRACE_NOTICE_LEAD_MS,
  type GraceNoticeMark,
  type GraceNoticeMoment,
  type GraceSlot,
  PLAN_GRACE_MS,
  PLANS,
} from "@portifact/contracts";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  acceptedMarks,
  GRACE_SEND_PATIENCE_MS,
  GRACE_WAIT_LEFT_MS,
  GRACE_WAIT_MAX_MS,
  type GraceNoticeRecord,
  graceNoticeCheck,
  graceNoticeDue,
  graceNoticeMoment,
  graceNoticeRank,
  graceNoticeStillDue,
  graceWait,
  planGraceNotices,
  readGraceNotices,
} from "./plan-grace-notices.ts";
import { graceForecastSteps, graceHoldEndDrops, graceScanStep, readGrace } from "./plans.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 11, 12);

function slot(from: number, until = from + PLAN_GRACE_MS): GraceSlot {
  return {
    plan: "pro",
    reason: "lowered",
    from,
    until,
    limits: {
      archiveMonths: PLANS.pro.limits.archiveMonths,
      retainedPreviousVersions: PLANS.pro.limits.retainedPreviousVersions,
      previousVersionRetentionDays: PLANS.pro.limits.previousVersionRetentionDays,
      accessLogRetentionDays: PLANS.pro.limits.accessLogRetentionDays,
      auditRetentionDays: PLANS.pro.limits.auditRetentionDays,
    },
    features: ["pin"],
  };
}

function record(slots: GraceSlot[] | string | null, marks: unknown = null) {
  return {
    plan: "free",
    seats: 1,
    validUntil: null,
    overrides: null,
    grace: typeof slots === "string" || slots === null ? slots : JSON.stringify(slots),
    graceNotices: marks,
  };
}

const MINUTE = 60_000;

/** A hold of the Team plan's values, which keep more than Pro's. */
function teamHold(from: number): GraceSlot {
  const { limits } = PLANS.team;
  return {
    ...slot(from),
    plan: "team",
    limits: {
      archiveMonths: limits.archiveMonths,
      retainedPreviousVersions: limits.retainedPreviousVersions,
      previousVersionRetentionDays: limits.previousVersionRetentionDays,
      accessLogRetentionDays: limits.accessLogRetentionDays,
      auditRetentionDays: limits.auditRetentionDays,
    },
    features: ["pin", "audit"],
  };
}

const mark = (held: GraceSlot, moment: GraceNoticeMoment): GraceNoticeMark => ({
  from: held.from,
  until: held.until,
  moment,
});

describe("the moment a hold has reached", () => {
  const held = slot(NOW);
  it.each([
    ["at the drop", NOW, "start"],
    ["with 15 days left", held.until - 15 * DAY, "start"],
    ["with exactly 14 days left", held.until - 14 * DAY, "two_weeks"],
    ["with 4 days left", held.until - 4 * DAY, "two_weeks"],
    ["with exactly 3 days left", held.until - 3 * DAY, "three_days"],
    ["with a minute left", held.until - 60_000, "three_days"],
    ["at its end", held.until, null],
    ["after its end", held.until + DAY, null],
  ] as const)("%s", (_, now, expected) => {
    expect(graceNoticeMoment(held, now)).toBe(expected);
  });

  it.each([
    [59, "start"],
    [14.0001, "start"],
    [14, "two_weeks"],
    [13, "two_weeks"],
    [3.0001, "two_weeks"],
    [3, "three_days"],
    [2, "three_days"],
    [0.5, "three_days"],
  ] as const)("with %d days left is %s, for the rule and the email due", (days, moment) => {
    const short = slot(NOW - DAY, NOW + days * DAY);
    expect(graceNoticeMoment(short, NOW)).toBe(moment);
    expect(graceNoticeDue(record([short]), NOW)?.moment).toBe(moment);
  });

  it("ranks the moments from the start to the last days", () => {
    expect(graceNoticeRank("start")).toBe(0);
    expect(graceNoticeRank("two_weeks")).toBe(1);
    expect(graceNoticeRank("three_days")).toBe(2);
  });
});

describe("which email is due", () => {
  const held = slot(NOW);
  const cases: {
    name: string;
    slots: GraceSlot[];
    marks: GraceNoticeMark[];
    now: number;
    due: GraceNoticeMoment | null;
  }[] = [
    { name: "a new hold: the start", slots: [held], marks: [], now: NOW, due: "start" },
    {
      name: "the start already sent",
      slots: [held],
      marks: [mark(held, "start")],
      now: NOW + DAY,
      due: null,
    },
    {
      name: "14 days left after the start",
      slots: [held],
      marks: [mark(held, "start")],
      now: held.until - 14 * DAY,
      due: "two_weeks",
    },
    {
      name: "the 14-day email already sent",
      slots: [held],
      marks: [mark(held, "two_weeks")],
      now: held.until - 5 * DAY,
      due: null,
    },
    {
      name: "3 days left after the 14-day email",
      slots: [held],
      marks: [mark(held, "two_weeks")],
      now: held.until - 3 * DAY,
      due: "three_days",
    },
    {
      name: "everything sent",
      slots: [held],
      marks: [mark(held, "three_days")],
      now: held.until - DAY,
      due: null,
    },
    {
      name: "a late scan with 10 days left: only the 14-day email, no start",
      slots: [held],
      marks: [],
      now: held.until - 10 * DAY,
      due: "two_weeks",
    },
    {
      name: "a late scan with 2 days left: only the 3-day email",
      slots: [held],
      marks: [],
      now: held.until - 2 * DAY,
      due: "three_days",
    },
    {
      name: "the start sent, then the scan was down past 14 days: the 3-day email only",
      slots: [held],
      marks: [mark(held, "start")],
      now: held.until - DAY,
      due: "three_days",
    },
    {
      name: "a short hold (10 days from its drop): its first email is the 14-day one",
      slots: [slot(NOW, NOW + 10 * DAY)],
      marks: [],
      now: NOW,
      due: "two_weeks",
    },
    {
      name: "a short hold (2 days): the 3-day email only",
      slots: [slot(NOW, NOW + 2 * DAY)],
      marks: [],
      now: NOW,
      due: "three_days",
    },
    { name: "a hold that ended", slots: [held], marks: [], now: held.until, due: null },
    { name: "no grace", slots: [], marks: [], now: NOW, due: null },
  ];
  it.each(cases)("$name", ({ slots, marks, now, due }) => {
    expect(graceNoticeDue(record(slots, JSON.stringify(marks)), now)?.moment ?? null).toBe(due);
  });

  it("never sends a moment twice or after a later one, minute by minute over a hold", () => {
    for (const length of [PLAN_GRACE_MS, 20 * DAY, 10 * DAY, 2 * DAY, 60_000]) {
      const short = slot(NOW, NOW + length);
      let marks: GraceNoticeMark[] = [];
      const sent: GraceNoticeMoment[] = [];
      for (let now = NOW; now < short.until + DAY; now += Math.max(60_000, length / 500)) {
        const due = graceNoticeDue(record([short], marks), now);
        if (due) {
          sent.push(due.moment);
          marks = due.marks;
        }
      }
      expect(new Set(sent).size).toBe(sent.length);
      expect(sent.map(graceNoticeRank)).toEqual([...sent.map(graceNoticeRank)].sort());
      expect(sent.at(-1)).toBe("three_days");
    }
  });

  it("sends one email when several holds are due, marks each, and keeps their later moments", () => {
    // Team lowered to Pro (keeps more, ends first), then Pro removed: both new at once.
    const first = teamHold(NOW - 10 * DAY);
    const second = slot(NOW);
    const gone = slot(NOW - 70 * DAY, NOW - 10 * DAY);
    const due = graceNoticeDue(
      record([second, first], JSON.stringify([mark(gone, "three_days")])),
      NOW,
      "scan",
    );
    // One email, for the hold ending first (both are at their start), both marked with its token.
    expect(due?.slot).toEqual(first);
    expect(due?.moment).toBe("start");
    expect(due?.marks).toEqual([
      { ...mark(first, "start"), claim: "scan" },
      { ...mark(second, "start"), claim: "scan" },
    ]);
    expect(graceNoticeDue(record([second, first], due?.marks), NOW + MINUTE)).toBeNull();
    // Each still gets its own later moments.
    const firstLater = graceNoticeDue(record([second, first], due?.marks), first.until - 10 * DAY);
    expect([firstLater?.slot, firstLater?.moment]).toEqual([first, "two_weeks"]);
    const secondLater = graceNoticeDue(
      record([second], JSON.stringify([mark(second, "start")])),
      second.until - 2 * DAY,
    );
    expect(secondLater?.moment).toBe("three_days");
  });

  it("picks the most urgent moment when due holds are at different moments", () => {
    const first = teamHold(NOW - 50 * DAY); // 10 days left: two_weeks
    const second = slot(NOW); // start
    const due = graceNoticeDue(record([second, first]), NOW, "scan");
    expect([due?.slot, due?.moment]).toEqual([first, "two_weeks"]);
    expect(due?.marks.map((m) => m.moment)).toEqual(["two_weeks", "start"]);
  });

  it("breaks a tie on the end by the earlier drop", () => {
    const a = slot(NOW - DAY, NOW + 30 * DAY);
    const b = slot(NOW - 2 * DAY, NOW + 30 * DAY);
    expect(graceNoticeDue(record([a, b]), NOW)?.slot).toEqual(b);
  });

  it("after unreadable marks, sends one email per hold, for its most urgent moment, then nothing", () => {
    const held = slot(NOW - 50 * DAY);
    const due = graceNoticeDue(record([held], "{bad"), NOW);
    expect(due?.moment).toBe("two_weeks");
    expect(graceNoticeDue(record([held], JSON.stringify(due?.marks)), NOW)).toBeNull();
  });

  it("announces nothing for an unreadable grace and reads unreadable marks as none", () => {
    expect(graceNoticeDue(record("not json"), NOW)).toBeNull();
    expect(graceNoticeDue(record(JSON.stringify([{ plan: "x" }])), NOW)).toBeNull();
    expect(graceNoticeDue(record([held], "not json"), NOW)?.moment).toBe("start");
    expect(graceNoticeDue(record([held], '[{"from":1}]'), NOW)?.moment).toBe("start");
  });

  it("does not announce a natural expiry before the grace scan stores it", () => {
    expect(
      graceNoticeDue({ plan: "pro", seats: 1, validUntil: NOW - DAY, overrides: null }, NOW),
    ).toBeNull();
  });
});

describe("reading the marks", () => {
  const held = slot(NOW);
  it.each([
    [null, []],
    [undefined, []],
    ["", []],
    ["{}", []],
    [JSON.stringify([mark(held, "start")]), [mark(held, "start")]],
    [[mark(held, "two_weeks")], [mark(held, "two_weeks")]],
    [JSON.stringify(Array(9).fill(mark(held, "start"))), []],
  ])("%j", (value, expected) => {
    expect(readGraceNotices(value)).toEqual(expected);
  });
});

describe("whether a scheduled email is still due when it is sent", () => {
  const held = slot(NOW);
  const notice = { ...mark(held, "start"), claim: "scan-1" };
  const marked = (slots: GraceSlot[] | string | null, claim = "scan-1") =>
    record(slots, JSON.stringify([{ ...mark(held, "start"), claim }]));
  it("sends while the hold runs, ends on that date, is at that moment and the mark is its own", () => {
    expect(graceNoticeStillDue(marked([held]), notice, NOW + DAY)).toEqual(held);
  });
  it.each([
    ["the plan was granted again (no grace)", marked(null), NOW],
    ["--no-grace or a fold ended it", marked([slot(NOW - DAY)]), NOW],
    ["it ends on another date", marked([slot(NOW, NOW + 30 * DAY)]), NOW],
    ["a later moment is due since", marked([held]), held.until - 10 * DAY],
    ["it ended", marked([held]), held.until],
    ["the grace cannot be read", marked("nope"), NOW],

    ["another scan's mark won", marked([held], "scan-2"), NOW],
    ["a later hold now covers its end", marked([held, teamHold(NOW + DAY)]), NOW + DAY],
  ])("is moot when %s", (_, row, now) => {
    expect(graceNoticeStillDue(row, notice, now)).toBeNull();
  });
  it("is moot without a plan row", () => {
    expect(graceNoticeStillDue(null, notice, NOW)).toBeNull();
  });

  it("waits while its mark has not landed, and is moot once another token holds the moment", () => {
    const three = { ...mark(slot(NOW - 58 * DAY), "three_days"), claim: "scan-1" };
    const held58 = slot(NOW - 58 * DAY);
    const below = record([held58], JSON.stringify([mark(held58, "two_weeks")]));
    // The job was written first and runs before the scan's mark: it waits.
    expect(graceNoticeCheck(below, three, NOW)).toEqual({ status: "wait" });
    expect(graceNoticeCheck(record([held58]), three, NOW)).toEqual({ status: "wait" });
    // The mark lands with its token: it sends.
    const landed = record([held58], JSON.stringify([three]));
    expect(graceNoticeCheck(landed, three, NOW)).toEqual({ status: "send", slot: held58 });
    // The scan crashed and the next one wrote its own token: this one is moot.
    const other = record([held58], JSON.stringify([{ ...three, claim: "scan-2" }]));
    expect(graceNoticeCheck(other, three, NOW)).toEqual({ status: "moot" });
  });
});

describe("which holds are announced", () => {
  it("only those on whose end a forecast step falls", () => {
    // Enterprise lowered to Team: the same retention, only features lost; nothing goes.
    const enterprise = slot(NOW);
    const { limits } = PLANS.enterprise;
    enterprise.plan = "enterprise";
    enterprise.limits = {
      archiveMonths: limits.archiveMonths,
      retainedPreviousVersions: limits.retainedPreviousVersions,
      previousVersionRetentionDays: limits.previousVersionRetentionDays,
      accessLogRetentionDays: limits.accessLogRetentionDays,
      auditRetentionDays: limits.auditRetentionDays,
    };
    enterprise.features = [...PLANS.enterprise.features];
    const team = { ...record([enterprise]), plan: "team" };
    expect(graceHoldEndDrops(team, enterprise)).toBe(
      graceForecastSteps(team, enterprise.until - 1).some((s) => s.from === enterprise.until),
    );
    expect(planGraceNotices(team, NOW).notice).toBeNull();
    // Archive months alone: dates only archives made meanwhile, so nothing goes either.
    const archive = { ...slot(NOW), limits: { ...slot(NOW).limits } };
    const own = PLANS.pro.limits;
    archive.limits = {
      archiveMonths: own.archiveMonths + 12,
      retainedPreviousVersions: own.retainedPreviousVersions,
      previousVersionRetentionDays: own.previousVersionRetentionDays,
      accessLogRetentionDays: own.accessLogRetentionDays,
      auditRetentionDays: own.auditRetentionDays,
    };
    const pro = { ...record([archive]), plan: "pro" };
    expect(graceHoldEndDrops(pro, archive)).toBe(false);
    expect(planGraceNotices(pro, NOW).notice).toBeNull();
  });
});

describe("holds another hold covers past their end", () => {
  it("are not announced but marked covered, until the holds change", () => {
    // Hand-applied: a later Team hold covers an earlier Pro one (the services end such a hold).
    const a = slot(NOW - 10 * DAY);
    const b = teamHold(NOW);
    const plan = planGraceNotices(record([a, b]), NOW + MINUTE, "scan");
    expect(plan.notice?.slot).toEqual(b);
    expect(plan.marks).toEqual([
      { ...mark(a, "three_days"), covered: 2 },
      { ...mark(b, "start"), claim: "scan" },
    ]);
    // Nothing more for A while the holds stay the same: no email, no write.
    const after = record([a, b], JSON.stringify(plan.marks));
    for (const now of [a.until - 13 * DAY, a.until - 2 * DAY]) {
      expect(planGraceNotices(after, now).notice?.slot ?? null).not.toEqual(a);
    }
    expect(planGraceNotices(after, NOW + 2 * MINUTE)).toMatchObject({
      notice: null,
      changed: false,
    });
    // A covered mark recorded with another number of holds is decided again.
    const changed = record([a], JSON.stringify(plan.marks));
    expect(planGraceNotices(changed, NOW + 2 * MINUTE).notice?.slot).toEqual(a);
  });

  it("records a covered hold without an email when nothing else is due", () => {
    const a = slot(NOW - 10 * DAY);
    const b = teamHold(NOW);
    const plan = planGraceNotices(
      record([a, b], JSON.stringify([{ ...mark(b, "start"), claim: "x" }])),
      NOW + MINUTE,
    );
    expect(plan).toEqual({
      notice: null,
      marks: [
        { ...mark(a, "three_days"), covered: 2 },
        { ...mark(b, "start"), claim: "x" },
      ],
      changed: true,
    });
  });

  it("are announced when the later hold keeps less", () => {
    const a = teamHold(NOW - 10 * DAY);
    const b = slot(NOW);
    expect(graceNoticeDue(record([a, b]), NOW + MINUTE)?.slot).toEqual(a);
  });
});

describe("holds that wait for their last warning", () => {
  /** A hold with `left` until its end at NOW. */
  const ending = (left: number) => slot(NOW + left - PLAN_GRACE_MS);
  const moves = (...args: Parameters<typeof graceWait>) => graceWait(...args).move !== null;

  it("ends three days from now instead, with the same length and the date it had", () => {
    const held = ending(DAY);
    const { move, unannounced } = graceWait(record([held], [mark(held, "two_weeks")]), NOW);
    const later = slot(NOW + 3 * DAY - PLAN_GRACE_MS);
    expect(move).toEqual({
      slots: [later],
      marks: [{ ...mark(later, "two_weeks"), original: held.until }],
    });
    expect(unannounced).toBeNull();
    const stored = record(move?.slots ?? [], move?.marks);
    expect(readGrace(stored).unreadable).toBe(false);
    expect(readGraceNotices(stored.graceNotices)).toEqual(move?.marks);
    // The next scan that works announces it, and the date it had is forgotten.
    const due = graceNoticeDue(stored, NOW + MINUTE);
    expect(due).toMatchObject({ moment: "three_days", slot: { until: NOW + 3 * DAY } });
    // The date it had goes only when the provider accepts the email.
    const scheduled = planGraceNotices(stored, NOW + MINUTE, "c").marks;
    expect(scheduled).toEqual([
      { ...mark(later, "three_days"), claim: "c", pending: NOW + MINUTE, original: held.until },
    ]);
    expect(acceptedMarks(scheduled, "other")).toBeNull();
    expect(acceptedMarks(scheduled, "c")).toEqual([{ ...mark(later, "three_days"), claim: "c" }]);
  });

  it("starts exactly at the time left and stops at the end", () => {
    expect(moves(record([ending(GRACE_WAIT_LEFT_MS)]), NOW)).toBe(true);
    expect(moves(record([ending(GRACE_WAIT_LEFT_MS + 1)]), NOW)).toBe(false);
    expect(moves(record([ending(1)]), NOW)).toBe(true);
    expect(moves(record([ending(0)]), NOW)).toBe(false);
  });

  it("waits up to its limit over the date it had, then ends and says so", () => {
    /** Three days before the limit, whatever was moved before. */
    const original = NOW + 3 * DAY - GRACE_WAIT_MAX_MS;
    const held = ending(DAY);
    const waited = { ...mark(held, "start"), original };
    expect(graceWait(record([held], [{ ...waited, original: original + 1 }]), NOW)).toMatchObject({
      move: { slots: [{ until: NOW + 3 * DAY }] },
      unannounced: null,
    });
    expect(graceWait(record([held], [waited]), NOW)).toMatchObject({
      move: { slots: [{ until: NOW + 3 * DAY }], marks: [{ original }] },
      unannounced: NOW + 3 * DAY,
    });
    // A day later only two days are left of it: no more, and it is still said.
    const last = graceWait(record([held], [{ ...waited, original: original - 2 * DAY }]), NOW);
    expect(last).toEqual({ move: null, unannounced: NOW + DAY });
  });

  it("is not for a hold already warned about, only for its own dates", () => {
    const held = ending(DAY);
    const last = mark(held, "three_days");
    expect(moves(record([held], [last]), NOW)).toBe(false);
    expect(moves(record([held], [{ ...last, until: last.until - 1 }]), NOW)).toBe(true);
    expect(moves(record([held], [mark(held, "start")]), NOW)).toBe(true);
  });

  it("is not for a hold whose end lets nothing go, nor for a grace that cannot be read", () => {
    expect(moves(record([ending(DAY), teamHold(NOW)]), NOW)).toBe(false);
    expect(moves(record("not json"), NOW)).toBe(false);
    expect(moves(record(null), NOW)).toBe(false);
    // It was covered when its mark was written, and is not any more: nobody was told.
    const held = ending(DAY);
    const covered = { ...mark(held, "three_days"), covered: 2 };
    expect(graceWait(record([held], [covered]), NOW).move?.marks).toMatchObject([
      { moment: "start", original: held.until },
    ]);
  });

  it("moves only the hold that waits, and keeps the others' marks", () => {
    const team = teamHold(NOW + DAY - PLAN_GRACE_MS);
    const pro = slot(NOW - 50 * DAY);
    const { move } = graceWait(record([team, pro], [mark(pro, "two_weeks")]), NOW);
    expect(move?.slots.map((held) => held.until)).toEqual([NOW + 3 * DAY, NOW + 10 * DAY]);
    expect(move?.marks).toContainEqual(mark(pro, "two_weeks"));
  });

  it("counts a scheduled warning as given only while it may still be accepted in time", () => {
    const held = ending(DAY);
    const asked = (pending: number) => [{ ...mark(held, "three_days"), claim: "c", pending }];
    expect(moves(record([held], asked(NOW - GRACE_SEND_PATIENCE_MS + 1)), NOW)).toBe(false);
    expect(graceWait(record([held], asked(NOW - GRACE_SEND_PATIENCE_MS)), NOW).move).toEqual({
      slots: [slot(NOW + 3 * DAY - PLAN_GRACE_MS)],
      marks: [
        {
          from: NOW + 3 * DAY - PLAN_GRACE_MS,
          until: NOW + 3 * DAY,
          moment: "two_weeks",
          original: held.until,
        },
      ],
    });
    // One scheduled just now for a hold that ends sooner than it may take is no warning.
    const near = ending(GRACE_SEND_PATIENCE_MS);
    const late = { ...mark(near, "three_days"), claim: "c", pending: NOW };
    expect(moves(record([near], [late]), NOW)).toBe(true);
    const enough = ending(GRACE_SEND_PATIENCE_MS + 1);
    expect(
      moves(record([enough], [{ ...late, until: enough.until, from: enough.from }]), NOW),
    ).toBe(false);
  });

  it("marks only a last warning as waiting to be accepted", () => {
    for (const [left, moment] of [
      [40 * DAY, "start"],
      [10 * DAY, "two_weeks"],
      [3 * DAY, "three_days"],
    ] as const) {
      const [told] = planGraceNotices(record([ending(left)]), NOW, "c").marks;
      expect(told?.moment).toBe(moment);
      expect(told?.pending).toBe(moment === "three_days" ? NOW : undefined);
    }
  });
});

describe("several holds of one owner that wait at once", () => {
  /** What tells the holds apart whatever their dates are; an earlier hold keeps more. */
  const kept = (held: GraceSlot) => held.limits.previousVersionRetentionDays;
  const hold = (until: number, days: number): GraceSlot => {
    const held = slot(until - PLAN_GRACE_MS);
    return { ...held, limits: { ...held.limits, previousVersionRetentionDays: days } };
  };
  const midnight = Date.UTC(2026, 10, 14);

  /**
   * The next moment after `at` when a scan may do anything: a hold comes close enough to its end
   * for an email or a wait, or ends, or its warning has not been accepted for too long.
   */
  function nextMoment(row: GraceNoticeRecord, at: number): number {
    const leads = [...Object.values(GRACE_NOTICE_LEAD_MS), GRACE_WAIT_LEFT_MS];
    const moments = [
      ...readGrace(row).slots.flatMap(({ until }) =>
        [...leads, GRACE_SEND_PATIENCE_MS, 0].map((lead) => until - lead),
      ),
      ...readGraceNotices(row.graceNotices).flatMap(({ pending }) =>
        pending === undefined ? [] : [pending + GRACE_SEND_PATIENCE_MS],
      ),
    ];
    return Math.min(...moments.filter((moment) => moment > at));
  }

  /**
   * Runs the scans while no email is ever accepted, and checks when each hold ends: never before
   * its own date nor past its own limit, and before that limit only when another hold still keeps
   * as much, so that its end lets nothing go. Returns the ends, by what each hold kept, and
   * every row a scan wrote. The scans that can do nothing are left out unless `every` is set: on
   * CI they took nearly all the time.
   */
  function unaccepted(holds: GraceSlot[], step: number, every = false) {
    let row: GraceNoticeRecord = record(holds);
    const ended = new Map<number, number>();
    const written: { at: number; row: GraceNoticeRecord }[] = [];
    let at = NOW;
    while (ended.size < holds.length && at < NOW + 120 * DAY) {
      const before = row;
      const scan = graceScanStep(row, at);
      const stored = scan ? readGrace(row).slots : [];
      for (const held of scan?.ended ?? []) {
        const original = holds.find((one) => kept(one) === kept(held))?.until ?? 0;
        const limit = original + GRACE_WAIT_MAX_MS;
        const covered = stored.some((one) => one.until > held.until && kept(one) >= kept(held));
        expect(held.until).toBeGreaterThanOrEqual(original);
        if (covered) expect(held.until).toBeLessThanOrEqual(limit);
        else expect(held.until).toBe(limit);
        ended.set(kept(held), held.until);
      }
      if (scan) row = { ...row, grace: JSON.stringify(scan.slots) };
      const { move } = graceWait(row, at);
      if (move) {
        const { slots, marks } = move;
        row = { ...row, grace: JSON.stringify(slots), graceNotices: JSON.stringify(marks) };
      }
      if (scan || move) {
        const { slots, unreadable } = readGrace(row);
        expect(unreadable).toBe(false);
        expect(new Set(slots.map((held) => `${held.from}:${held.until}`)).size).toBe(slots.length);
      }
      const plan = planGraceNotices(row, at, `c${at}`);
      if (plan.changed) row = { ...row, graceNotices: JSON.stringify(plan.marks) };
      if (row !== before) written.push({ at, row });
      const quiet = every || row !== before ? 1 : Math.ceil((nextMoment(row, at) - at) / step);
      at += step * quiet;
    }
    expect(ended.size).toBe(holds.length);
    return { ended, written };
  }

  it.each([
    ["a day apart", [midnight, midnight + DAY]],
    ["weeks apart", [midnight, midnight + 25 * DAY]],
    ["exactly as long as the wait", [midnight, midnight + 30 * DAY]],
    ["three of them", [midnight, midnight + 3 * DAY, midnight + 22 * DAY]],
  ])("each wait for thirty days over their own date: %s", (_name, ends) => {
    // The later hold keeps more, so each end lets something go.
    const holds = ends.map((until, i) => hold(until, 200 + i));
    const { ended } = unaccepted(holds, DAY / 4);
    expect(ended.get(200 + ends.length - 1)).toBe((ends.at(-1) ?? 0) + GRACE_WAIT_MAX_MS);
  });

  it.each([200, 300])(
    "leaves out only scans that do nothing (the first hold keeps %i)",
    (first) => {
      const holds = [3, 11, 12].map((day, i) =>
        hold(midnight + day * DAY + i, first + (first === 200 ? i : -i)),
      );
      const all = unaccepted(holds, DAY / 6, true);
      expect(all.written.length).toBeGreaterThan(30);
      expect(unaccepted(holds, DAY / 6)).toEqual(all);
    },
  );

  it.each([
    ["every hour", DAY / 24],
    ["every three hours", DAY / 8],
    ["every eight hours", DAY / 3],
  ])("holds whatever they keep and whenever they end, with scans %s", async (_name, step) => {
    const one = fc.record({
      day: fc.integer({ min: 1, max: 55 }),
      odd: fc.constantFrom(0, 0, 1, 977, 43_200_013),
    });
    await fc.assert(
      fc.property(
        fc.uniqueArray(one, {
          minLength: 2,
          maxLength: 5,
          selector: ({ day, odd }) => day * DAY + odd,
        }),
        fc.boolean(),
        (list, falling) => {
          const ends = list.map(({ day, odd }) => midnight + day * DAY + odd).sort((a, b) => a - b);
          unaccepted(
            ends.map((until, i) => hold(until, falling ? 300 - i : 200 + i)),
            step,
          );
        },
      ),
      { numRuns: 10 },
    );
  });

  it("never gives a moved hold the dates of one that is there, stored or not", () => {
    // Both end now + 3 days; the third is there already on those very dates.
    const there = hold(NOW + 3 * DAY, 298);
    const { move } = graceWait(
      record([hold(NOW + DAY, 300), hold(NOW + 2 * DAY, 299), there]),
      NOW,
    );
    expect(move?.slots.map((held) => held.until)).toEqual(Array(3).fill(NOW + 3 * DAY));
    const starts = move?.slots.map((held) => held.from) ?? [];
    expect(new Set(starts).size).toBe(3);
    expect(starts[2]).toBe(there.from);
    expect(move?.marks.map((told) => told.from).sort()).toEqual(starts.slice(0, 2).sort());
    // A plan's own expiry, on its limit's dates, which the grace scan has not stored yet.
    const original = NOW + 3 * DAY - GRACE_WAIT_MAX_MS;
    const near = hold(NOW + DAY, 400);
    const waited = { ...mark(near, "start"), original };
    const expired = {
      ...record([near], [waited]),
      plan: "pro",
      validUntil: NOW + 3 * DAY - PLAN_GRACE_MS,
    };
    const [moved] = graceWait(expired, NOW).move?.slots ?? [];
    expect(moved?.until).toBe(NOW + 3 * DAY);
    expect(moved?.from).not.toBe(expired.validUntil);
  });
});
