import { expect, it } from "vitest";
import { semanticRanking } from "./semantic-search.ts";

it("fuses literal and meaning ranks without confusing their score scales", () => {
  const texts = ["café", "espresso", "cafe", "coffee shop", "server"];
  const vectors = [
    [1, 0],
    [1, 0],
    [0.8, 0.2],
    [0.9, 0.1],
    [0, 1],
  ];
  expect(semanticRanking(texts, vectors, false)).toEqual([0, 2, 1]);
  expect(semanticRanking(texts, vectors, true)).toEqual([1, 0, 2]);
  expect(
    semanticRanking(
      ["cafe", "café"],
      [
        [1, 0],
        [0, 1],
      ],
      true,
    ),
  ).toEqual([0]);
});
it("finds keywords inside unsegmented Japanese and Chinese, preserving whole Latin words", () => {
  expect(
    semanticRanking(
      ["東京", "東京都", "京都"],
      [
        [1, 0],
        [0, 1],
        [0, 1],
      ],
      true,
    ),
  ).toEqual([0]);
  expect(
    semanticRanking(
      ["文件", "项目文件"],
      [
        [1, 0],
        [0, 1],
      ],
      true,
    ),
  ).toEqual([0]);
  expect(
    semanticRanking(
      ["car", "cargo"],
      [
        [1, 0],
        [0, 1],
      ],
      true,
    ),
  ).toEqual([]);
});
it("rejects partial, incompatible, nonfinite or zero vectors", () => {
  for (const vectors of [[], [[1]], [[1], [1, 1]], [[1], [NaN]], [[1], [0]]])
    expect(() => semanticRanking(["a", "b"], vectors, false)).toThrow();
});
