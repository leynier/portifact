import { expect, it } from "vitest";
import { embeddings } from "../src/api/search.ts";

it("only uses a configured embedding model and refuses invalid responses", async () => {
  expect(embeddings({})).toBeUndefined();
  const run = embeddings({
    AI: {
      async run(model, input) {
        expect(model).toBe("@cf/baai/bge-m3");
        expect(input).toEqual({ text: ["x"], truncate_inputs: true });
        return { data: [[1]] };
      },
    },
  });
  expect(await run?.(["x"])).toEqual([[1]]);
  await expect(
    embeddings({
      AI: {
        async run() {
          return { data: null };
        },
      },
    })?.(["text"]),
  ).rejects.toThrow();
});
