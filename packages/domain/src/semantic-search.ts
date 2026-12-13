/** The space's text never goes into an instruction or prompt. The model returns only vectors. */
function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (const [i, x] of a.entries()) {
    const y = b[i] ?? 0;
    dot += x * y;
    aa += x * x;
    bb += y * y;
  }
  return dot / Math.sqrt(aa * bb);
}

function words(text: string) {
  return (
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/** Reciprocal rank fusion. Do not add raw text scores to cosine similarities. */
export function semanticRanking(texts: string[], vectors: number[][], hybrid: boolean): number[] {
  const query = vectors[0];
  if (
    !query?.length ||
    texts.length !== vectors.length ||
    vectors.some(
      (row) =>
        row.length !== query.length || !row.every(Number.isFinite) || !row.some((x) => x !== 0),
    )
  )
    throw new Error("Invalid embedding result");
  const terms = [...new Set(words(texts[0] ?? ""))];
  const scores = texts.slice(1).map((text, index) => {
    const tokens = new Set(words(text));
    const literal = hybrid
      ? terms.filter(
          (term) =>
            tokens.has(term) ||
            (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
              term,
            ) &&
              [...tokens].some((token) => token.includes(term))),
        ).length
      : 0;
    return { index, literal, similarity: cosine(query, vectors[index + 1] ?? []) };
  });
  const ranked = new Map<number, number>();
  for (const metric of ["similarity", "literal"] as const) {
    scores
      .filter((row) => (metric === "literal" ? row.literal > 0 : row.similarity >= 0.45))
      .sort((a, b) => b[metric] - a[metric] || b.similarity - a.similarity)
      .forEach(({ index }, rank) => {
        ranked.set(index, (ranked.get(index) ?? 0) + 1 / (61 + rank));
      });
  }
  return [...ranked.entries()].sort((a, b) => b[1] - a[1]).map(([index]) => index);
}
