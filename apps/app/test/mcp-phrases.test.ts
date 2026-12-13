import { describe, expect, it } from "vitest";
import { publishSentence } from "../src/mcp/phrases.ts";

const base = {
  artifactId: "abcdefghij",
  versionId: "ver_1",
  versionNumber: 2,
  url: "https://abcdefghij.portifact.dev/",
  expiresAt: "2027-01-12T00:00:00.000Z",
};

describe("publishSentence", () => {
  it("names who can open a new artifact", () => {
    const text = publishSentence({ ...base, accessMode: "restricted", created: true });
    expect(text).toContain("Created artifact abcdefghij");
    expect(text).toContain("It expires 2027-01-12T00:00:00.000Z.");
    expect(text).not.toContain("undefined");
  });

  it("says access is unchanged on an update", () => {
    const text = publishSentence({ ...base, accessMode: "public", created: false });
    expect(text).toContain("Published version 2 of abcdefghij");
    expect(text).toContain("access unchanged");
  });

  it("asks the agent to confirm access for an answer replayed from before the fields existed", () => {
    const text = publishSentence(base);
    expect(text).toContain("Published version 2 of abcdefghij");
    expect(text).toContain("Call get_artifact to confirm who can open it");
    expect(text).not.toContain("undefined");
  });
});
