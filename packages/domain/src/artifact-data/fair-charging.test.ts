// Decision 0026, addendum of 2026-12-10 ("Fair charging and higher limits"): a page that saves one
// small document per decision (a create, then replacements) in an `own` collection fits a working
// day of saves within Team's per-artifact limits, on the reference object.
import { PLANS } from "@portifact/contracts/plans";
import { describe, expect, it } from "vitest";
import {
  context,
  envelope,
  NOW,
  OWNER,
  op,
  value,
  visitor,
} from "../testing/artifact-data-fixtures.ts";
import { memoryObject } from "../testing/artifact-data-object.ts";
import { dayOf } from "./charging.ts";

describe("fair charging on Team's limits", () => {
  it("allows at least 1,000 create and replace saves a day on one artifact", async () => {
    const limits = PLANS.team.data.perArtifact;
    const object = await memoryObject();
    const base = envelope();
    value(
      await object.declare(
        op(base),
        OWNER,
        { name: "decisions", mode: "own" },
        context({ limits }),
      ),
    );
    const writer = visitor("decider");
    let saves = 0;
    let id = "";
    // One save every 600 ms stays inside the per-author write rate and the same UTC day; every
    // tenth save starts a new decision document.
    for (let index = 0; index < 1_000; index++) {
      const at = NOW + index * 600;
      const ctx = context({ limits, now: at });
      const body = { decision: index, note: index % 2 === 0 ? "yes" : "no" };
      if (index % 10 === 0) {
        const created = await object.create(op(base, at), writer, "decisions", body, ctx);
        if (!created.ok) break;
        id = String(value<{ _id: string }>(created)._id);
      } else {
        const replaced = await object.replace(op(base, at), writer, "decisions", id, body, ctx);
        if (!replaced.ok) break;
      }
      saves += 1;
    }
    expect(saves).toBe(1_000);
    const day = (await object.view()).durable.days.get(dayOf(NOW));
    expect(day?.growth ?? 0).toBeLessThan(limits.rowsWrittenPerDay);
    expect(day?.cleanup ?? 0).toBeLessThan(limits.cleanupRowsPerDay);
  });

  it("still runs out before 1,000 saves at delivery 8's limits, which is why they rose", async () => {
    // Fair charging alone does not make Team's former 2,000 growth rows a day enough for a day of
    // decisions: the limits had to rise too.
    const object = await memoryObject();
    const limits = {
      ...PLANS.team.data.perArtifact,
      rowsWrittenPerDay: 2_000,
      cleanupRowsPerDay: 2_000,
    };
    const base = envelope();
    value(
      await object.declare(
        op(base),
        OWNER,
        { name: "decisions", mode: "own" },
        context({ limits }),
      ),
    );
    const writer = visitor("decider");
    let saves = 0;
    for (let index = 0; index < 1_000; index++) {
      const at = NOW + index * 600;
      const created = await object.create(
        op(base, at),
        writer,
        "decisions",
        { decision: index },
        context({ limits, now: at }),
      );
      if (!created.ok) {
        expect(created).toMatchObject({ code: "quota_exceeded" });
        break;
      }
      saves += 1;
    }
    expect(saves).toBeLessThan(1_000);
  });
});
