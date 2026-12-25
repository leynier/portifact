import { describe, expect, it } from "vitest";
import { modelTests, shardTests } from "./quarantine-model.ts";

// The model check runs as several files, each with a share of the orders. An order in no file
// would silently never be checked.
// Written exactly as `import.meta.glob(`: Vitest caches the transformed file on disk under any
// other spelling, and the list would miss a file added later.
const files = import.meta.glob("./quarantine-model-check.*.test.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("the files of the quarantine model check", () => {
  const shards = Object.values(files).map((source) => {
    const [, shard, of] = source.match(/^runShard\((\d+), (\d+)\);$/m) ?? [];
    return { shard: Number(shard), of: Number(of) };
  });

  it("are one per shard", () => {
    const of = shards.length;
    expect(of).toBeGreaterThan(1);
    expect(shards.toSorted((a, b) => a.shard - b.shard)).toEqual(
      Array.from({ length: of }, (_, index) => ({ shard: index + 1, of })),
    );
  });

  it("run every order of every family exactly once", () => {
    const keys = (tests: ReturnType<typeof modelTests>) =>
      tests.flatMap((test) => test.orders.map((order) => `${test.group}: ${order.join()}`));
    const run = shards.flatMap(({ shard, of }) => keys(shardTests(shard, of)));
    expect(run.toSorted()).toEqual(keys(modelTests()).toSorted());
    expect(new Set(run).size).toBe(1560);
  });
});
