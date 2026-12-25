// The request hash of the documents object (decision 0026, "The request hash"): native, the same
// digests as the domain's, and run once per command. The object's Worker has 200 ms of CPU
// (`limits.cpu_ms`), so what the largest bulk writes hash is asserted as bytes, never as time.
import { PLANS } from "@portifact/contracts";
import type { ArtifactDataLimits, DataEnvelope } from "@portifact/contracts/artifact-data";
import { ARTIFACT_DATA } from "@portifact/contracts/artifact-data";
import { requestHash, sha256Hex } from "@portifact/domain/artifact-data";
import { describe, expect, it } from "vitest";
import { storeFor } from "../src/documents.ts";
import { nativeSha256Hex } from "../src/hash.ts";
import { RealObject } from "./driver.ts";

const now = Date.UTC(2026, 11, 25);
const owner = { kind: "owner" as const, id: "u_owner" };
const base: DataEnvelope = {
  artifactId: "art_hash",
  region: "default",
  ownerId: "u_owner",
  generation: 0,
  epoch: 0,
};
let operations = 0;
const change = (): DataEnvelope => {
  operations += 1;
  return { ...base, opId: `${now}.${String(operations).padStart(12, "a")}` };
};

/** A body whose JSON takes exactly `size` bytes. */
const bodyOf = (size: number, letter: string) => ({ text: letter.repeat(size - 11) });

describe("the native request hash", () => {
  it("gives the domain's digests for every length from 0 to 300, in one and more bytes", () => {
    for (let length = 0; length <= 300; length++) {
      for (const text of [
        "a".repeat(length),
        "\u00e9".repeat(length),
        "\u{1f600}".repeat(length),
      ]) {
        expect(nativeSha256Hex(text), String(length)).toBe(sha256Hex(text));
      }
    }
  });

  it("gives the domain's digests for random large texts, lone surrogates included", () => {
    for (let round = 0; round < 12; round++) {
      const units = new Uint16Array(1 + Math.floor(Math.random() * 30_000));
      crypto.getRandomValues(units);
      let text = "";
      for (const unit of units) text += String.fromCharCode(unit);
      expect(nativeSha256Hex(text)).toBe(sha256Hex(text));
    }
  });

  it("is what the deployed object uses", async () => {
    await new RealObject().run((_store, instance, state) => {
      expect(storeFor(state, instance.clients).hash).toBe(nativeSha256Hex);
    });
  });
});

describe("the largest bulk writes a plan allows", () => {
  for (const plan of ["free", "pro", "team"] as const) {
    it(`hash the request once on ${plan}`, async () => {
      const limits: ArtifactDataLimits = PLANS[plan].data.perArtifact;
      const count = ARTIFACT_DATA.caps.bulkDocuments;
      await new RealObject().run((_store, instance, state) => {
        const hashed: number[] = [];
        const store = storeFor(state, instance.clients, {
          hash: (text) => {
            hashed.push(new TextEncoder().encode(text).length);
            return nativeSha256Hex(text);
          },
        });
        const context = { now, limits };
        const must = <T>(answer: { ok: true; value?: T } | { ok: false; message: string }): T => {
          if (!answer.ok) throw new Error(answer.message);
          return answer.value as T;
        };
        must(store.declare(change(), owner, { name: "notes", mode: "own" }, context));

        hashed.length = 0;
        const documents = Array.from({ length: count }, () => bodyOf(limits.documentBytes, "x"));
        const input = { collection: "notes", documents };
        const { ids } = must(store.bulkCreate(change(), owner, input, context));
        const created = JSON.stringify(["bulk_create", input]);
        expect(hashed).toEqual([created.length]);

        hashed.length = 0;
        const next = {
          collection: "notes",
          documents: ids.map((id) => ({ id, body: bodyOf(limits.documentBytes, "y") })),
        };
        must(store.bulkReplace(change(), owner, next, context));
        const replaced = JSON.stringify(["bulk_replace", next]);
        expect(hashed).toEqual([replaced.length]);
        // The API and the CLI refuse a body over 8 MiB, so no request is larger than that.
        expect(replaced.length).toBeLessThan(8 * 1024 * 1024);

        // The record holds the digest the domain computes, so a retry finds it.
        const records = store.inspect("pf_ops").map((row) => row.request_hash);
        expect(records).toContain(requestHash(["bulk_create", input]));
        expect(records).toContain(requestHash(["bulk_replace", next]));
      });
    });
  }
});
