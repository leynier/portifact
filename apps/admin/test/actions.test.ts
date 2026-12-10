// The admin panel's actions (decision 0030, second delivery): every action runs the operator
// tool's own command and answers exactly what the CLI answers for the same input; it needs the
// panel's origin, a sign-in from the last hour, a reason and, when it harms or notifies, the
// action's keyword typed; and every attempt leaves its admin log event with its outcome.
import { env } from "cloudflare:test";
import {
  type AdminAction,
  ATTACHMENT_LIMITS,
  BACKGROUND,
  UNMETERED_DATA_LIMITS,
} from "@portifact/contracts";
import { regionsFromEnv, schema, withRequestContext } from "@portifact/db";
import {
  actionConfirmation,
  actionFingerprint,
  operatorInvocation,
  withDataLimitsLifted,
} from "@portifact/domain";
import { formatExpiry, reportOutcomeEmail } from "@portifact/emails";
import { runOperator } from "@portifact/jobs/operator";
import { suppressEmail } from "@portifact/services";
import { eq, sql } from "drizzle-orm";
import { type CryptoKey, exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCESS_HEADER, clearAccessKeyCache } from "../src/worker/access.ts";
import type { Env } from "../src/worker/env.ts";
import { createAdminWorker } from "../src/worker/index.ts";

const NOW = Date.UTC(2026, 11, 6, 12);
const ISSUER = "https://team.cloudflareaccess.com";
const AUD = "a".repeat(64);
const CERTS = `${ISSUER}/cdn-cgi/access/certs`;
const ORIGIN = "https://admin.portifact.com";
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const WHY = { facts: "It asks for bank passwords.", ground: "Acceptable Use Policy: phishing." };
const WHY_ARGS = ["--facts", WHY.facts, "--ground", WHY.ground];
const LIFT = "The owner removed the page.";

let signing: CryptoKey;
let publicJwk: JWK;
let clock = NOW;

const worker = createAdminWorker({
  fetch: async (input) =>
    input === CERTS ? Response.json({ keys: [publicJwk] }) : new Response("nope", { status: 404 }),
  now: () => clock,
});

async function token(issuedAt = NOW - 10_000, email = "ops@example.com") {
  return new SignJWT({
    email,
    aud: [AUD],
    iss: ISSUER,
    iat: Math.floor(issuedAt / 1000),
    exp: Math.floor(NOW / 1000) + 3600,
  })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .sign(signing);
}

const regions = () => regionsFromEnv(withRequestContext(env, BACKGROUND));
const db = () => regions().get("default").db;
const global = () => regions().global;
const cli = (argv: string[], at = NOW) => runOperator(regions(), argv, at);

function post(path: string, body: unknown, jwt: string, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      [ACCESS_HEADER]: jwt,
      "sec-fetch-site": "same-origin",
      origin: ORIGIN,
      "content-type": "application/json",
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const call = (req: Request, bindings: Partial<Env> = {}) =>
  worker.fetch(req, { ...(env as unknown as Env), ...bindings });

type Fields = Record<string, unknown> & { action: AdminAction["action"] };

/** A complete action body: a fresh key, a reason and the confirmation the action asks for. */
function body(fields: Fields, extra: Partial<{ key: string; reason: string }> = {}): AdminAction {
  const draft = {
    key: extra.key ?? `k_${crypto.randomUUID().replaceAll("-", "")}`,
    reason: extra.reason ?? "Report rep_1 checked by hand.",
    ...fields,
  } as AdminAction;
  const confirm = actionConfirmation(draft);
  return (confirm === null ? draft : { ...draft, confirm }) as AdminAction;
}

async function act(fields: Fields, extra: Partial<{ key: string; reason: string }> = {}) {
  const response = await call(post("/api/actions", body(fields, extra), await token()));
  return {
    status: response.status,
    json: (await response.json()) as {
      outcome?: string;
      output?: string;
      replayed?: boolean;
      error?: { code: string; message: string };
    },
  };
}

/** The admin log in the order it was written. */
async function events() {
  return global().select().from(schema.adminEvents).orderBy(sql`rowid`);
}

/* Seeds -------------------------------------------------------------------------------------- */

function newArtifactId(): string {
  let id = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(10))) id += ALPHABET[byte % 32];
  return id;
}

const hex = (n: number) =>
  [...crypto.getRandomValues(new Uint8Array(n))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

async function user(): Promise<string> {
  const id = `u_${hex(8)}`;
  await db()
    .insert(schema.users)
    .values({
      id,
      name: "Owner",
      email: `${id}@example.test`,
      emailVerified: true,
      createdAt: new Date(NOW),
      updatedAt: new Date(NOW),
    });
  await db()
    .insert(schema.accountUsage)
    .values({ ownerId: id, activeArtifacts: 1, monthStartedAt: NOW });
  return id;
}

async function artifactOf(ownerId: string): Promise<string> {
  const id = newArtifactId();
  await db()
    .insert(schema.artifacts)
    .values({
      id,
      ownerId,
      type: "site",
      name: "Launch plan",
      state: "active",
      accessMode: "public",
      expiresAt: NOW + 86_400_000,
    });
  return id;
}

async function suspendedArtifact(withhold = false) {
  const owner = await user();
  const artifact = await artifactOf(owner);
  const argv = ["suspend-artifact", artifact, "--reason", "phishing", ...WHY_ARGS];
  expect((await cli(withhold ? [...argv, "--withhold-notice"] : argv)).exitCode).toBe(0);
  return { owner, artifact };
}

async function branded(suspended = false) {
  const owner = await user();
  await db()
    .insert(schema.ownerPlans)
    .values({ ownerId: owner, plan: "pro", seats: 1, grantedBy: "test", updatedAt: NOW });
  await db()
    .insert(schema.ownerBrands)
    .values({ ownerId: owner, name: "Acme", accentColor: "#1a2b3c", updatedAt: NOW });
  if (suspended) {
    expect((await cli(["suspend-brand", owner, "--reason", "spam", ...WHY_ARGS])).exitCode).toBe(0);
  }
  return { owner };
}

async function attachment(state: "attached" | "withheld" | "removable") {
  const owner = await user();
  const artifact = await artifactOf(owner);
  const thread = `th_${hex(6)}`;
  const message = `m_${hex(6)}`;
  const file = `att_${hex(6)}`;
  await db().insert(schema.annotationThreads).values({
    id: thread,
    artifactId: artifact,
    versionId: "v",
    ownerId: owner,
    authorId: owner,
    target: "{}",
    targetBytes: 2,
    path: "index.html",
    updatedAt: NOW,
  });
  await db().insert(schema.annotationMessages).values({
    id: message,
    threadId: thread,
    artifactId: artifact,
    ownerId: owner,
    authorId: owner,
    body: "x",
    bodyBytes: 1,
  });
  await db()
    .insert(schema.commentAttachments)
    .values({
      id: file,
      artifactId: artifact,
      ownerId: owner,
      uploadedBy: owner,
      name: "shot.png",
      size: 10,
      sha256: "a".repeat(64),
      state: "pending",
      expiresAt: NOW + 60_000,
    });
  await db()
    .update(schema.commentAttachments)
    .set({
      state: "attached",
      threadId: thread,
      messageId: message,
      contentType: "image/png",
      expiresAt: null,
      attachedAt: NOW,
    })
    .where(eq(schema.commentAttachments.id, file));
  if (state !== "attached") {
    const at = state === "removable" ? NOW - ATTACHMENT_LIMITS.removalWaitMs : NOW;
    const argv = ["withhold-attachment", artifact, file, "--reason", "copyright", ...WHY_ARGS];
    expect((await cli(argv, at)).exitCode).toBe(0);
  }
  return { owner, artifact, file };
}

async function workspace() {
  const admin = await user();
  const slug = `ws-${hex(4)}`;
  expect((await cli(["workspace-create", slug, "--name", "Acme", "--admin", admin])).exitCode).toBe(
    0,
  );
  const [row] = await global()
    .select({ id: schema.workspaces.id })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.slug, slug));
  return { admin, slug, workspace: row?.id ?? "" };
}

async function serviceToken(kind: "service" | "scim") {
  const { admin, workspace: workspaceId } = await workspace();
  const id = `${kind === "service" ? "st" : "sc"}_${hex(16)}`;
  const common = {
    id,
    workspaceId,
    label: "CI",
    tokenHash: hex(32),
    createdBy: admin,
    createdAt: NOW,
    expiresAt: NOW + 86_400_000,
  };
  if (kind === "service") {
    await global()
      .insert(schema.serviceTokens)
      .values({ ...common, role: "editor", scopes: "artifacts:read" });
  } else {
    await global().insert(schema.scimTokens).values(common);
  }
  return { token: id };
}

async function report() {
  const owner = await user();
  const artifact = await artifactOf(owner);
  const id = `rep_${hex(8)}`;
  await global()
    .insert(schema.abuseReports)
    .values({
      id,
      artifactId: artifact,
      reason: "phishing",
      details: "A fake bank login.",
      reporterEmail: "reporter@example.test",
      locale: "es",
      createdAt: NOW - 3_600_000,
    });
  return { owner, artifact, report: id };
}

async function domain() {
  const owner = await user();
  const artifact = await artifactOf(owner);
  const hostname = `docs-${hex(4)}.example.com`;
  await global()
    .insert(schema.customDomains)
    .values({
      hostname,
      ownerId: owner,
      artifactId: artifact,
      region: "default",
      state: "active",
      token: hex(16),
      verifiedAt: NOW,
      checkedAt: NOW,
    });
  return { owner, artifact, hostname };
}

async function rightsRequest() {
  const owner = await user();
  const artifact = await artifactOf(owner);
  const id = `drr_${hex(8)}`;
  await db()
    .insert(schema.dataRightsRequests)
    .values({
      id,
      artifactId: artifact,
      visitorId: `v_${hex(8)}`,
      kind: "access",
      state: "undeliverable",
      reason: "no_admin",
      createdAt: NOW - 86_400_000,
    });
  return { owner, artifact, request: id };
}

/* Parity ------------------------------------------------------------------------------------- */

type Ids = Record<string, string>;

interface Case {
  name: AdminAction["action"];
  seed(): Promise<Ids>;
  panel(ids: Ids): Fields;
  cli(ids: Ids): string[];
  /** The clock both run at, when the action depends on time having passed. */
  at?: number;
}

const CASES: Case[] = [
  {
    name: "set-plan",
    seed: async () => ({ owner: await user() }),
    panel: (i) => ({ action: "set-plan", owner: i.owner as string, plan: "pro", seats: 1 }),
    cli: (i) => ["set-plan", i.owner as string, "pro", "--seats", "1"],
  },
  {
    name: "remove-plan",
    seed: async () => ({ owner: await user() }),
    panel: (i) => ({ action: "remove-plan", owner: i.owner as string, noGrace: true }),
    cli: (i) => ["remove-plan", i.owner as string, "--no-grace"],
  },
  {
    name: "suspend-artifact",
    seed: async () => {
      const owner = await user();
      return { owner, artifact: await artifactOf(owner) };
    },
    panel: (i) => ({
      action: "suspend-artifact",
      artifactId: i.artifact as string,
      abuseReason: "phishing",
      ...WHY,
    }),
    cli: (i) => ["suspend-artifact", i.artifact as string, "--reason", "phishing", ...WHY_ARGS],
  },
  {
    name: "reinstate-artifact",
    seed: () => suspendedArtifact(),
    panel: (i) => ({ action: "reinstate-artifact", artifactId: i.artifact as string, facts: LIFT }),
    cli: (i) => ["reinstate-artifact", i.artifact as string, "--facts", LIFT],
  },
  {
    name: "suspend-account",
    seed: async () => ({ owner: await user() }),
    panel: (i) => ({
      action: "suspend-account",
      userId: i.owner as string,
      abuseReason: "spam",
      ...WHY,
      withholdNotice: true,
    }),
    cli: (i) => [
      "suspend-account",
      i.owner as string,
      "--reason",
      "spam",
      ...WHY_ARGS,
      "--withhold-notice",
    ],
  },
  {
    name: "reinstate-account",
    seed: async () => {
      const owner = await user();
      expect(
        (await cli(["suspend-account", owner, "--reason", "spam", ...WHY_ARGS])).exitCode,
      ).toBe(0);
      return { owner };
    },
    panel: (i) => ({ action: "reinstate-account", userId: i.owner as string, facts: LIFT }),
    cli: (i) => ["reinstate-account", i.owner as string, "--facts", LIFT],
  },
  {
    name: "suspend-brand",
    seed: () => branded(),
    panel: (i) => ({
      action: "suspend-brand",
      ownerId: i.owner as string,
      abuseReason: "impersonation",
      ...WHY,
    }),
    cli: (i) => ["suspend-brand", i.owner as string, "--reason", "impersonation", ...WHY_ARGS],
  },
  {
    name: "reinstate-brand",
    seed: () => branded(true),
    panel: (i) => ({ action: "reinstate-brand", ownerId: i.owner as string, facts: LIFT }),
    cli: (i) => ["reinstate-brand", i.owner as string, "--facts", LIFT],
  },
  {
    name: "send-statement",
    seed: () => suspendedArtifact(true),
    panel: (i) => ({
      action: "send-statement",
      targetKind: "artifact",
      targetId: i.artifact as string,
    }),
    cli: (i) => ["send-statement", "artifact", i.artifact as string],
  },
  {
    name: "withhold-attachment",
    seed: () => attachment("attached"),
    panel: (i) => ({
      action: "withhold-attachment",
      artifactId: i.artifact as string,
      attachmentId: i.file as string,
      abuseReason: "copyright",
      ...WHY,
    }),
    cli: (i) => [
      "withhold-attachment",
      i.artifact as string,
      i.file as string,
      "--reason",
      "copyright",
      ...WHY_ARGS,
    ],
  },
  {
    name: "reinstate-attachment",
    seed: () => attachment("withheld"),
    panel: (i) => ({
      action: "reinstate-attachment",
      artifactId: i.artifact as string,
      attachmentId: i.file as string,
      facts: LIFT,
    }),
    cli: (i) => ["reinstate-attachment", i.artifact as string, i.file as string, "--facts", LIFT],
  },
  {
    name: "remove-attachment",
    seed: () => attachment("removable"),
    panel: (i) => ({
      action: "remove-attachment",
      artifactId: i.artifact as string,
      attachmentId: i.file as string,
    }),
    cli: (i) => ["remove-attachment", i.artifact as string, i.file as string],
  },
  {
    name: "hold-artifact",
    seed: () => suspendedArtifact(true),
    panel: (i) => ({
      action: "hold-artifact",
      artifactId: i.artifact as string,
      ground: "Preservation order 12/2026.",
      until: "2027-06-01",
    }),
    cli: (i) => [
      "hold-artifact",
      i.artifact as string,
      "--ground",
      "Preservation order 12/2026.",
      "--until",
      "2027-06-01",
    ],
  },
  {
    name: "release-hold",
    seed: async () => {
      const ids = await suspendedArtifact(true);
      const held = await cli(["hold-artifact", ids.artifact, "--ground", "Order."]);
      expect(held.exitCode).toBe(0);
      return ids;
    },
    panel: (i) => ({ action: "release-hold", artifactId: i.artifact as string }),
    cli: (i) => ["release-hold", i.artifact as string],
  },
  {
    name: "resolve-report",
    seed: () => report(),
    panel: (i) => ({ action: "resolve-report", reportId: i.report as string, status: "actioned" }),
    cli: (i) => ["resolve-report", i.report as string, "actioned"],
  },
  {
    name: "workspace-create",
    seed: async () => ({ admin: await user(), slug: `new-${hex(4)}` }),
    panel: (i) => ({
      action: "workspace-create",
      slug: i.slug as string,
      name: "Acme Labs",
      adminUserId: i.admin as string,
      plan: "team",
      seats: 3,
    }),
    cli: (i) => [
      "workspace-create",
      i.slug as string,
      "--name",
      "Acme Labs",
      "--admin",
      i.admin as string,
      "--plan",
      "team",
      "--seats",
      "3",
    ],
  },
  {
    name: "workspace-delete",
    seed: () => workspace(),
    panel: (i) => ({ action: "workspace-delete", slug: i.slug as string }),
    cli: (i) => ["workspace-delete", i.slug as string, "--confirm", i.slug as string],
  },
  {
    name: "lift-email-suppression",
    seed: async () => {
      const email = `bounced-${hex(4)}@example.test`;
      await suppressEmail(global(), { email, reason: "hard_bounce", now: NOW });
      return { email };
    },
    panel: (i) => ({ action: "lift-email-suppression", email: i.email as string }),
    cli: (i) => ["lift-email-suppression", i.email as string],
  },
  {
    name: "revoke-service-token",
    seed: () => serviceToken("service"),
    panel: (i) => ({ action: "revoke-service-token", tokenId: i.token as string }),
    cli: (i) => ["revoke-service-token", i.token as string],
  },
  {
    name: "revoke-scim-token",
    seed: () => serviceToken("scim"),
    panel: (i) => ({ action: "revoke-scim-token", tokenId: i.token as string }),
    cli: (i) => ["revoke-scim-token", i.token as string],
  },
  {
    name: "detach-domain",
    seed: () => domain(),
    panel: (i) => ({ action: "detach-domain", hostname: i.hostname as string }),
    cli: (i) => ["detach-domain", i.hostname as string],
  },
  {
    name: "block-domain",
    seed: async () => ({ name: `evil-${hex(4)}.example` }),
    panel: (i) => ({ action: "block-domain", name: i.name as string }),
    cli: (i) => ["block-domain", i.name as string, "--note", "Report rep_1 checked by hand."],
  },
  {
    name: "unblock-domain",
    seed: async () => {
      const name = `old-${hex(4)}.example`;
      expect((await cli(["block-domain", name, "--note", "x"])).exitCode).toBe(0);
      return { name };
    },
    panel: (i) => ({ action: "unblock-domain", name: i.name as string }),
    cli: (i) => ["unblock-domain", i.name as string],
  },
  {
    name: "budget-override",
    seed: async () => ({}),
    panel: () => ({ action: "budget-override", level: "alert50", hours: 2 }),
    cli: () => [
      "budget-override",
      "alert50",
      "--note",
      "Report rep_1 checked by hand.",
      "--hours",
      "2",
    ],
  },
  {
    name: "data-rights-resolve",
    seed: () => rightsRequest(),
    panel: (i) => ({
      action: "data-rights-resolve",
      requestId: i.request as string,
      region: "default",
    }),
    cli: (i) => ["data-rights-resolve", i.request as string, "--region", "default"],
  },
];

/** The output with each seeded ID and every generated one replaced by a placeholder. */
function normalized(output: string, ids: Ids): string {
  let text = output;
  for (const [name, value] of Object.entries(ids)) text = text.replaceAll(value, `<${name}>`);
  return text.replace(/\b(dec|sus|hold|lh|ws|mdl|ae)_[A-Za-z0-9]+/g, "<$1>");
}

let signingReady = false;
beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  signing = pair.privateKey;
  publicJwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  signingReady = true;
});
beforeEach(() => {
  clearAccessKeyCache();
  clock = NOW;
  expect(signingReady).toBe(true);
});

describe("every action answers what the operator tool answers", () => {
  // Every action of the brief, and nothing else, is offered.
  it("covers each action once", () => {
    expect(CASES.map((c) => c.name).sort()).toEqual(
      [
        "set-plan",
        "remove-plan",
        "suspend-artifact",
        "reinstate-artifact",
        "suspend-account",
        "reinstate-account",
        "suspend-brand",
        "reinstate-brand",
        "send-statement",
        "withhold-attachment",
        "reinstate-attachment",
        "remove-attachment",
        "hold-artifact",
        "release-hold",
        "resolve-report",
        "workspace-create",
        "workspace-delete",
        "lift-email-suppression",
        "revoke-service-token",
        "revoke-scim-token",
        "detach-domain",
        "block-domain",
        "unblock-domain",
        "budget-override",
        "data-rights-resolve",
      ].sort(),
    );
  });

  for (const c of CASES) {
    it(`${c.name}: succeeds with the CLI's output and records its event`, async () => {
      const mine = await c.seed();
      const theirs = await c.seed();
      const reference = await cli(c.cli(theirs), c.at ?? NOW);
      expect(reference.exitCode, reference.output).toBe(0);
      const before = (await events()).length;
      const result = await act(c.panel(mine));
      expect(result.status, JSON.stringify(result.json)).toBe(200);
      expect(result.json.outcome).toBe("done");
      expect(result.json.replayed).toBe(false);
      expect(normalized(result.json.output ?? "", mine)).toBe(normalized(reference.output, theirs));
      const recorded = await events();
      expect(recorded).toHaveLength(before + 1);
      expect(recorded.at(-1)).toMatchObject({
        kind: `action.${c.name}`,
        actorEmail: "ops@example.com",
        reason: "Report rep_1 checked by hand.",
        outcome: "done",
        at: NOW,
      });
    });
  }
});

describe("refusals answer what the operator tool answers", () => {
  const MISSING: Fields[] = [
    { action: "set-plan", owner: `ws_${"0".repeat(32)}`, plan: "team" },
    { action: "remove-plan", owner: `ws_${"0".repeat(32)}` },
    {
      action: "suspend-artifact",
      artifactId: "zzzzzzzzzz",
      abuseReason: "spam",
      ...WHY,
    },
    { action: "reinstate-artifact", artifactId: "zzzzzzzzzz", facts: LIFT },
    { action: "suspend-account", userId: "u_missing", abuseReason: "spam", ...WHY },
    { action: "reinstate-account", userId: "u_missing", facts: LIFT },
    { action: "suspend-brand", ownerId: "u_missing", abuseReason: "spam", ...WHY },
    { action: "reinstate-brand", ownerId: "u_missing", facts: LIFT },
    { action: "send-statement", targetKind: "account", targetId: "u_missing" },
    {
      action: "withhold-attachment",
      artifactId: "zzzzzzzzzz",
      attachmentId: "att_missing",
      abuseReason: "spam",
      ...WHY,
    },
    {
      action: "reinstate-attachment",
      artifactId: "zzzzzzzzzz",
      attachmentId: "att_missing",
      facts: LIFT,
    },
    { action: "remove-attachment", artifactId: "zzzzzzzzzz", attachmentId: "att_missing" },
    { action: "hold-artifact", artifactId: "zzzzzzzzzz", ground: "Order." },
    { action: "release-hold", artifactId: "zzzzzzzzzz" },
    { action: "resolve-report", reportId: "rep_missing", status: "dismissed" },
    { action: "workspace-create", slug: "orphan", name: "Orphan", adminUserId: "u_missing" },
    { action: "workspace-delete", slug: "no-such-space" },
    { action: "lift-email-suppression", email: "nobody@example.test" },
    { action: "revoke-service-token", tokenId: `st_${"0".repeat(32)}` },
    { action: "revoke-scim-token", tokenId: `sc_${"0".repeat(32)}` },
    { action: "detach-domain", hostname: "nothing.example.com" },
    { action: "block-domain", name: "co.uk" },
    { action: "unblock-domain", name: "never-blocked.example" },
    { action: "budget-override", level: "panic" },
    { action: "data-rights-resolve", requestId: "drr_missing", region: "default" },
  ];

  it("refuses each action on a missing target exactly as the CLI does, and logs it refused", async () => {
    expect(new Set(MISSING.map((fields) => fields.action)).size).toBe(CASES.length);
    let refused = 0;
    for (const fields of MISSING) {
      const full = body(fields);
      const invocation = operatorInvocation(full);
      const reference = await runOperator(
        regions(),
        [
          ...invocation.positional,
          ...[...invocation.options].flatMap(([k, v]) => (v === "" ? [`--${k}`] : [`--${k}`, v])),
        ],
        NOW,
      );
      // Most refuse; a few (reinstating what is not suspended) answer that nothing changed.
      const outcome = reference.exitCode === 0 ? "done" : "refused";
      if (outcome === "refused") refused += 1;
      const result = await act(fields);
      expect(result.status, fields.action).toBe(200);
      expect(result.json.outcome, fields.action).toBe(outcome);
      expect(result.json.output, fields.action).toBe(reference.output);
      expect((await events()).at(-1), fields.action).toMatchObject({
        kind: `action.${fields.action}`,
        outcome,
      });
    }
    expect(refused).toBeGreaterThanOrEqual(20);
  });
});

describe("what an action needs", () => {
  const suspend = (artifactId: string): Fields => ({
    action: "suspend-artifact",
    artifactId,
    abuseReason: "phishing",
    ...WHY,
  });
  const stateOf = async (id: string) =>
    (
      await db()
        .select({ state: schema.artifacts.state })
        .from(schema.artifacts)
        .where(eq(schema.artifacts.id, id))
    )[0]?.state;

  it("refuses a sign-in older than an hour with login_required, runs nothing and logs nothing", async () => {
    const artifact = await artifactOf(await user());
    const before = (await events()).length;
    const stale = await token(NOW - 60 * 60_000 - 1_000);
    const response = await call(post("/api/actions", body(suspend(artifact)), stale));
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "login_required" } });
    expect(await stateOf(artifact)).toBe("active");
    expect((await events()).length).toBe(before);
    // Reading keeps the whole Access session.
    const me = await call(
      new Request(`${ORIGIN}/api/me`, {
        headers: { [ACCESS_HEADER]: stale, "sec-fetch-site": "same-origin" },
      }),
    );
    expect(me.status).toBe(200);
    // An hour exactly is still recent.
    const edge = await call(
      post("/api/actions", body(suspend(artifact)), await token(NOW - 60 * 60_000)),
    );
    expect(edge.status).toBe(200);
  });

  it("refuses a missing or wrong confirmation, runs nothing and logs nothing", async () => {
    const artifact = await artifactOf(await user());
    const before = (await events()).length;
    const jwt = await token();
    const draft = body(suspend(artifact));
    // The target is no longer the confirmation: only the action's keyword, exactly.
    for (const confirm of [undefined, "", artifact, "SUSPEND", "suspend "]) {
      const response = await call(post("/api/actions", { ...draft, confirm }, jwt));
      expect(response.status, String(confirm)).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "confirmation_required", message: "Type suspend exactly to confirm." },
      });
    }
    expect(await stateOf(artifact)).toBe("active");
    expect((await events()).length).toBe(before);
  });

  it("needs a reason, and runs an action that needs no confirmation without one", async () => {
    const jwt = await token();
    const draft = body({ action: "unblock-domain", name: "a.example" });
    const { reason: _reason, ...noReason } = draft;
    expect((await call(post("/api/actions", noReason, jwt))).status).toBe(400);
    expect((await call(post("/api/actions", { ...draft, reason: "  " }, jwt))).status).toBe(400);
    expect(draft.confirm).toBeUndefined();
    const ok = await call(post("/api/actions", draft, jwt));
    expect(await ok.json()).toMatchObject({ outcome: "refused" });
  });

  it("refuses anything but a same-origin POST from the panel's origin", async () => {
    const artifact = await artifactOf(await user());
    const jwt = await token();
    const draft = body(suspend(artifact));
    for (const headers of [
      { origin: "https://app.portifact.com" },
      { origin: "https://admin.portifact.com.evil.test" },
      { origin: "null" },
      { "sec-fetch-site": "same-site" },
      { "sec-fetch-site": "cross-site" },
    ]) {
      const response = await call(post("/api/actions", draft, jwt, headers));
      expect(response.status, JSON.stringify(headers)).toBe(403);
    }
    const noOrigin = new Request(`${ORIGIN}/api/actions`, {
      method: "POST",
      headers: { [ACCESS_HEADER]: jwt, "sec-fetch-site": "same-origin" },
      body: JSON.stringify(draft),
    });
    expect((await call(noOrigin)).status).toBe(403);
    const noAccess = new Request(`${ORIGIN}/api/actions`, {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin", origin: ORIGIN },
      body: JSON.stringify(draft),
    });
    expect((await call(noAccess)).status).toBe(403);
    const get = new Request(`${ORIGIN}/api/actions`, {
      headers: { [ACCESS_HEADER]: jwt, "sec-fetch-site": "same-origin", origin: ORIGIN },
    });
    expect((await call(get)).status).toBe(405);
    expect((await call(post("/api/actions/other", draft, jwt))).status).toBe(404);
    expect((await call(post("/api/actions", "{", jwt))).status).toBe(400);
    expect(
      (await call(post("/api/actions", draft, jwt, { "content-type": "text/plain" }))).status,
    ).toBe(400);
    expect((await call(post("/api/actions", { ...draft, extra: 1 }, jwt))).status).toBe(400);
    expect(await stateOf(artifact)).toBe("active");
  });

  it("keeps a value that starts with -- a value, never another option", async () => {
    const artifact = await artifactOf(await user());
    const result = await act({
      ...suspend(artifact),
      facts: "--withhold-notice was typed here on purpose.",
    });
    expect(result.json.outcome).toBe("done");
    const decisions = await db()
      .select({
        notice: schema.moderationDecisions.notice,
        facts: schema.moderationDecisions.facts,
      })
      .from(schema.moderationDecisions)
      .where(eq(schema.moderationDecisions.targetId, artifact));
    expect(decisions).toEqual([
      { notice: "pending", facts: "--withhold-notice was typed here on purpose." },
    ]);
  });
});

describe("the admin log of an action", () => {
  it("masks any address in the reason and never stores the suppressed address", async () => {
    const email = `jane.doe-${hex(3)}@example.test`;
    await suppressEmail(global(), { email, reason: "hard_bounce", now: NOW });
    // Later than every other event, so it leads the log's first page.
    clock = NOW + 60_000;
    const result = await act(
      { action: "lift-email-suppression", email },
      { reason: `Asked by ${email} through\nsupport.` },
    );
    expect(result.json.outcome).toBe("done");
    const last = (await events()).at(-1);
    expect(last).toMatchObject({
      kind: "action.lift-email-suppression",
      targetId: null,
      reason: "Asked by j***@example.test through support.",
    });
    expect(JSON.stringify(await events())).not.toContain(email);
    const log = await call(
      new Request(`${ORIGIN}/api/log`, {
        headers: { [ACCESS_HEADER]: await token(), "sec-fetch-site": "same-origin" },
      }),
    );
    const page = (await log.json()) as { items: Record<string, unknown>[] };
    expect(page.items[0]).toEqual({
      id: last?.id,
      at: NOW + 60_000,
      actorEmail: "ops@example.com",
      kind: "action.lift-email-suppression",
      targetId: null,
      reason: "Asked by j***@example.test through support.",
      outcome: "done",
    });
  });

  it("runs a key once: a retry answers the first outcome, another action with it is refused", async () => {
    const artifact = await artifactOf(await user());
    const key = `k_${hex(10)}`;
    const fields: Fields = {
      action: "suspend-artifact",
      artifactId: artifact,
      abuseReason: "phishing",
      ...WHY,
    };
    const first = await act(fields, { key });
    expect(first.json).toMatchObject({ outcome: "done", replayed: false });
    const again = await act(fields, { key });
    expect(again.json).toEqual({ outcome: "done", output: first.json.output, replayed: true });
    const decisions = await db()
      .select()
      .from(schema.moderationDecisions)
      .where(eq(schema.moderationDecisions.targetId, artifact));
    expect(decisions).toHaveLength(1);
    const other = await act({ action: "release-hold", artifactId: artifact }, { key });
    expect(other.status).toBe(409);
    expect(other.json.error?.code).toBe("idempotency_conflict");
    expect((await events()).filter((event) => event.idempotencyKey === key)).toHaveLength(1);
  });

  it("refuses a pasted token secret before the admin log records anything", async () => {
    const before = await events();
    // Shaped like the secrets at run time, never written out whole.
    const secrets = {
      "revoke-service-token": `pfst_${"Q".repeat(43)}`,
      "revoke-scim-token": `pfsc_${"Q".repeat(43)}`,
    } as const;
    for (const [action, tokenId] of Object.entries(secrets)) {
      const result = await act({ action: action as Fields["action"], tokenId });
      expect(result.status).toBe(400);
      expect(result.json.error?.code).toBe("invalid_input");
    }
    const after = await events();
    expect(after).toHaveLength(before.length);
    expect(JSON.stringify(after)).not.toContain("Q".repeat(43));
  });

  it("binds a key to its request: the same key with other arguments is refused, never replayed", async () => {
    const owner = await user();
    const key = `retry-${hex(8)}`;
    const pro = await act({ action: "set-plan", owner, plan: "pro" }, { key });
    expect(pro.json).toMatchObject({ outcome: "done", replayed: false });
    const team = await act({ action: "set-plan", owner, plan: "team" }, { key });
    expect(team.status).toBe(409);
    expect(team.json.error?.code).toBe("idempotency_conflict");
    const [plan] = await db()
      .select({ plan: schema.ownerPlans.plan })
      .from(schema.ownerPlans)
      .where(eq(schema.ownerPlans.ownerId, owner));
    expect(plan?.plan).toBe("pro");
    // Another reason is another request too.
    const reworded = await act(
      { action: "set-plan", owner, plan: "pro" },
      { key, reason: "Another reason." },
    );
    expect(reworded.status).toBe(409);
    // Two suppression lifts share a null target: only the fingerprint tells them apart.
    const liftKey = `retry-${hex(8)}`;
    const first = `lift-${hex(3)}@example.test`;
    const second = `lift-${hex(3)}@example.test`;
    await suppressEmail(global(), { email: first, reason: "hard_bounce", now: NOW });
    await suppressEmail(global(), { email: second, reason: "hard_bounce", now: NOW });
    const lifted = await act({ action: "lift-email-suppression", email: first }, { key: liftKey });
    expect(lifted.json.outcome).toBe("done");
    const other = await act({ action: "lift-email-suppression", email: second }, { key: liftKey });
    expect(other.status).toBe(409);
    expect(other.json.error?.code).toBe("idempotency_conflict");
    const still = await cli(["email-suppressions"]);
    expect(still.output).not.toContain(first.slice(0, 9));
    expect((await events()).filter((event) => event.idempotencyKey === liftKey)).toHaveLength(1);
  });

  it("binds a key to the operator who used it: another verified operator gets a conflict", async () => {
    const owner = await user();
    const key = `retry-${hex(8)}`;
    const fields = body({ action: "remove-plan", owner }, { key });
    const bindings = { ADMIN_EMAILS: "ops@example.com,second@example.com" };
    const mine = await call(post("/api/actions", fields, await token()), bindings);
    expect(((await mine.json()) as { outcome: string }).outcome).toBeDefined();
    const theirs = await call(
      post("/api/actions", fields, await token(NOW - 10_000, "second@example.com")),
      bindings,
    );
    expect(theirs.status).toBe(409);
    expect(await theirs.json()).toMatchObject({ error: { code: "idempotency_conflict" } });
  });

  it("records a refusal that follows a change as failed, and replays its output", async () => {
    const { workspace: id } = await workspace();
    // A comment retention rule the plan change takes away, whose R2 guard cannot be deleted.
    await global()
      .update(schema.workspaces)
      .set({ policy: { commentRetentionDays: 90, unknown: true } as never })
      .where(eq(schema.workspaces.id, id));
    const refusing = new Proxy(env.ARTIFACTS, {
      get(target, property) {
        if (property === "delete") return () => Promise.reject(new Error("R2 down"));
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const key = `retry-${hex(8)}`;
    const request = body({ action: "set-plan", owner: id, plan: "free" }, { key });
    const first = await call(post("/api/actions", request, await token()), {
      ARTIFACTS: refusing,
    });
    const answer = (await first.json()) as { outcome: string; output: string; replayed: boolean };
    expect(answer).toMatchObject({ outcome: "failed", replayed: false });
    expect(answer.output).toContain(`Granted free to ${id}.`);
    expect(answer.output).toContain("could not be deleted (R2 refused)");
    const [event] = (await events()).filter((row) => row.idempotencyKey === key);
    expect(event).toMatchObject({ outcome: "failed", output: answer.output });
    const replay = await call(post("/api/actions", request, await token()));
    expect(await replay.json()).toEqual({
      outcome: "failed",
      output: answer.output,
      replayed: true,
    });
  });

  it("answers in_progress for a key whose first attempt never reported back", async () => {
    const key = `k_${hex(10)}`;
    await global()
      .insert(schema.adminEvents)
      .values({
        id: `ae_${hex(16)}`,
        at: NOW,
        actorEmail: "ops@example.com",
        kind: "action.unblock-domain",
        targetId: "a.example",
        reason: "x",
        outcome: "pending",
        idempotencyKey: key,
        requestHash: await actionFingerprint(
          "ops@example.com",
          body({ action: "unblock-domain", name: "a.example" }, { key }),
        ),
      });
    const result = await act({ action: "unblock-domain", name: "a.example" }, { key });
    expect(result.status).toBe(409);
    expect(result.json.error?.code).toBe("in_progress");
  });

  it("records a command that throws as failed, after recording it as pending", async () => {
    const artifact = await artifactOf(await user());
    const failing = new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => {
            if (query.includes("moderation_decisions")) throw new Error("D1_ERROR: down");
            return target.prepare(query);
          };
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const response = await call(
      post(
        "/api/actions",
        body({ action: "suspend-artifact", artifactId: artifact, abuseReason: "spam", ...WHY }),
        await token(),
      ),
      { DB: failing },
    );
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ error: { code: "internal" } });
    expect((await events()).at(-1)).toMatchObject({
      kind: "action.suspend-artifact",
      targetId: artifact,
      outcome: "failed",
    });
  });

  it("runs nothing when the event cannot be recorded first", async () => {
    const artifact = await artifactOf(await user());
    const failing = new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => {
            if (query.includes("admin_events")) throw new Error("D1_ERROR: down");
            return target.prepare(query);
          };
        }
        const value = Reflect.get(target, property);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const response = await call(
      post(
        "/api/actions",
        body({ action: "suspend-artifact", artifactId: artifact, abuseReason: "spam", ...WHY }),
        await token(),
      ),
      { DB: failing },
    );
    expect(response.status).toBe(500);
    const [row] = await db()
      .select({ state: schema.artifacts.state })
      .from(schema.artifacts)
      .where(eq(schema.artifacts.id, artifact));
    expect(row?.state).toBe("active");
  });
});

describe("lifting an owner's data limits", () => {
  it("runs set-plan with the merged overrides, keeps the row's values and starts no grace", async () => {
    const owner = await user();
    const base = { limits: { activeArtifacts: 300 } };
    const grant = (overrides: unknown) =>
      act({
        action: "set-plan",
        owner,
        plan: "team",
        seats: 3,
        until: "2027-06-30",
        note: "Pilot",
        ...(overrides === null ? {} : { overrides: JSON.stringify(overrides) }),
      });
    const row = async () =>
      (
        await db()
          .select({
            plan: schema.ownerPlans.plan,
            seats: schema.ownerPlans.seats,
            note: schema.ownerPlans.note,
            overrides: schema.ownerPlans.overrides,
            grace: schema.ownerPlans.grace,
          })
          .from(schema.ownerPlans)
          .where(eq(schema.ownerPlans.ownerId, owner))
      )[0];
    expect((await grant(base)).json).toMatchObject({ outcome: "done" });
    const lifted = withDataLimitsLifted(base, true);
    expect((await grant(lifted)).json).toMatchObject({ outcome: "done" });
    expect(await row()).toEqual({
      plan: "team",
      seats: 3,
      note: "Pilot",
      overrides: { ...base, data: { perArtifact: UNMETERED_DATA_LIMITS } },
      grace: null,
    });
    expect((await grant(withDataLimitsLifted(lifted, false))).json).toMatchObject({
      outcome: "done",
    });
    expect(await row()).toMatchObject({ overrides: base, grace: null });
  });
});

describe("the notice preview", () => {
  async function preview(fields: Fields) {
    const response = await call(post("/api/actions/preview", body(fields), await token()));
    return {
      status: response.status,
      json: (await response.json()) as {
        notices?: { audience: string; subject: string; text: string }[];
      },
    };
  }

  it("shows the statement the managers and the named data authors would get, and logs the preview", async () => {
    const artifact = await artifactOf(await user());
    // No data authors named: the jobs Worker emails only the managers.
    const unnamed = await preview({
      action: "suspend-artifact",
      artifactId: artifact,
      abuseReason: "phishing",
      ...WHY,
    });
    expect(unnamed.json.notices?.map((notice) => notice.audience)).toEqual(["managers"]);
    const result = await preview({
      action: "suspend-artifact",
      artifactId: artifact,
      abuseReason: "phishing",
      ...WHY,
      dataAuthors: ["v_named"],
    });
    expect(result.status).toBe(200);
    const notices = result.json.notices ?? [];
    expect(notices.map((notice) => notice.audience)).toEqual(["managers", "data_authors"]);
    expect(notices[0]?.text).toContain(WHY.facts);
    expect(notices[0]?.text).toContain(WHY.ground);
    expect(notices[0]?.text).toContain("Launch plan");
    expect(notices[0]?.text).toContain(`https://app.portifact.com/artifacts/${artifact}`);
    expect((await events()).at(-1)).toMatchObject({
      kind: "preview.notice",
      targetId: artifact,
      outcome: null,
    });
    // Nothing was suspended.
    const [row] = await db()
      .select({ state: schema.artifacts.state })
      .from(schema.artifacts)
      .where(eq(schema.artifacts.id, artifact));
    expect(row?.state).toBe("active");
  });

  it("shows nothing for a withheld notice or an action that emails nobody, without logging", async () => {
    const before = (await events()).length;
    const withheld = await preview({
      action: "suspend-account",
      userId: "u_any",
      abuseReason: "spam",
      ...WHY,
      withholdNotice: true,
    });
    expect(withheld.json).toEqual({ notices: [], confirm: "suspend", target: "u_any" });
    expect((await preview({ action: "block-domain", name: "x.example" })).json).toEqual({
      notices: [],
      confirm: "block",
      target: "x.example",
    });
    expect((await preview({ action: "unblock-domain", name: "x.example" })).json).toEqual({
      notices: [],
      confirm: null,
      target: "x.example",
    });
    expect((await events()).length).toBe(before);
  });

  it("shows each kind of statement: account, brand, attachment, a withheld one to send, reinstatements", async () => {
    const owner = await user();
    const account = await preview({
      action: "suspend-account",
      userId: owner,
      abuseReason: "spam",
      ...WHY,
    });
    expect(account.json.notices?.[0]?.text).toContain("https://app.portifact.com/settings");
    const { owner: brandOwner } = await branded(true);
    const brand = await preview({ action: "reinstate-brand", ownerId: brandOwner, facts: LIFT });
    expect(brand.json.notices?.[0]?.text).toContain("https://app.portifact.com/branding");
    expect(brand.json.notices?.[0]?.text).toContain(LIFT);
    // A reinstatement is recorded without a category, so its email shows none.
    expect(brand.json.notices?.[0]?.text).not.toContain("Category");
    const file = await attachment("withheld");
    const reinstated = await preview({
      action: "reinstate-attachment",
      artifactId: file.artifact,
      attachmentId: file.file,
      facts: LIFT,
    });
    expect(reinstated.json.notices).toHaveLength(1);
    // The person who attached the file is told too, never named by address.
    expect(reinstated.json.notices?.[0]?.audience).toBe("managers_and_uploader");
    expect(reinstated.json.notices?.[0]?.text).toContain(file.file);
    expect(reinstated.json.notices?.[0]?.text).not.toContain("Category");
    expect(JSON.stringify(reinstated.json)).not.toContain(`${file.owner}@example.test`);
    const { artifact } = await suspendedArtifact(true);
    const withheld = await preview({
      action: "send-statement",
      targetKind: "artifact",
      targetId: artifact,
    });
    expect(withheld.json.notices?.[0]?.text).toContain(WHY.facts);
    const fresh = await preview({
      action: "send-statement",
      targetKind: "artifact",
      targetId: artifact,
      statement: { facts: "New facts.", ground: "New ground." },
    });
    expect(fresh.json.notices?.[0]?.text).toContain("New facts.");
    const reinstate = await preview({
      action: "reinstate-artifact",
      artifactId: artifact,
      facts: LIFT,
    });
    expect(reinstate.json.notices?.[0]?.text).toContain(LIFT);
    expect(reinstate.json.notices?.[0]?.text).not.toContain("Category");
    expect(reinstate.json.notices?.map((notice) => notice.audience)).toEqual(["managers"]);
    const nothingWithheld = await preview({
      action: "send-statement",
      targetKind: "account",
      targetId: owner,
    });
    expect(nothingWithheld.json).toEqual({ notices: [], confirm: "send", target: owner });
  });

  it("shows exactly the withheld statement send-statement sends: the open suspension's, with its own category and date", async () => {
    const owner = await user();
    const artifact = await artifactOf(owner);
    // An earlier suspension, its statement withheld and never sent, then lifted.
    const earlier = ["suspend-artifact", artifact, "--reason", "phishing"];
    const old = ["--facts", "Old facts.", "--ground", "Old ground.", "--withhold-notice"];
    expect((await cli([...earlier, ...old], NOW - 5 * 86_400_000)).exitCode).toBe(0);
    expect(
      (await cli(["reinstate-artifact", artifact, "--facts", LIFT], NOW - 4 * 86_400_000)).exitCode,
    ).toBe(0);
    // The open suspension's statement was sent: there is nothing withheld to send now.
    const sent = ["suspend-artifact", artifact, "--reason", "spam", ...WHY_ARGS];
    expect((await cli(sent, NOW - 3 * 86_400_000)).exitCode).toBe(0);
    const nothing = await preview({
      action: "send-statement",
      targetKind: "artifact",
      targetId: artifact,
    });
    expect(nothing.json.notices).toEqual([]);
    const refused = await cli(["send-statement", "artifact", artifact]);
    expect(refused.exitCode).toBe(1);
    // Lifted again and suspended with a withheld statement: that one, and only that one.
    expect(
      (await cli(["reinstate-artifact", artifact, "--facts", LIFT], NOW - 2 * 86_400_000)).exitCode,
    ).toBe(0);
    const current = [
      "suspend-artifact",
      artifact,
      "--reason",
      "malware",
      "--facts",
      "Current facts.",
      "--ground",
      "Current ground.",
      "--withhold-notice",
    ];
    expect((await cli(current, NOW - 86_400_000)).exitCode).toBe(0);
    const shown = await preview({
      action: "send-statement",
      targetKind: "artifact",
      targetId: artifact,
    });
    const notices = shown.json.notices ?? [];
    expect(notices.map((notice) => notice.audience)).toEqual(["managers"]);
    const text = notices[0]?.text ?? "";
    expect(text).toContain("Current facts.");
    expect(text).toContain("Current ground.");
    expect(text).not.toContain("Old facts.");
    expect(text).toContain("Category: malware, exploits or cryptocurrency mining");
    expect(text).toContain(`Decided: ${formatExpiry(NOW - 86_400_000)}`);
  });

  it("shows the report outcome in the reporter's language, and the rights request a retry resends", async () => {
    const { report: id, artifact } = await report();
    const outcome = await preview({ action: "resolve-report", reportId: id, status: "dismissed" });
    expect(outcome.json.notices?.map((notice) => notice.audience)).toEqual(["reporter"]);
    expect(outcome.json.notices?.[0]?.text).toContain(`https://${artifact}.portifact.dev`);
    const spanish = reportOutcomeEmail({
      outcome: "dismissed",
      artifactOrigin: `https://${artifact}.portifact.dev`,
      reportedAt: NOW - 3_600_000,
      locale: "es",
    });
    expect(outcome.json.notices?.[0]).toEqual({
      audience: "reporter",
      subject: spanish.subject,
      text: spanish.text,
    });
    const { request } = await rightsRequest();
    const retry = await preview({
      action: "data-rights-resolve",
      requestId: request,
      region: "default",
      retry: true,
    });
    expect(retry.json.notices?.[0]?.audience).toBe("managers");
    expect(
      (
        await preview({
          action: "data-rights-resolve",
          requestId: request,
          region: "default",
        })
      ).json,
    ).toEqual({ notices: [], confirm: "resolve", target: request });
  });

  it("links a workspace's space and leaves an EU artifact's name out, as the jobs Worker does", async () => {
    const admin = await user();
    const slug = `eu-${hex(4)}`;
    const created = await cli([
      "workspace-create",
      slug,
      "--name",
      "Acme EU",
      "--admin",
      admin,
      "--region",
      "eu",
    ]);
    expect(created.exitCode, created.output).toBe(0);
    const [space] = await global()
      .select({ id: schema.workspaces.id })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.slug, slug));
    const artifact = newArtifactId();
    await global()
      .insert(schema.artifactDirectory)
      .values({ id: artifact, region: "eu", createdAt: NOW });
    await regions()
      .get("eu")
      .db.insert(schema.artifacts)
      .values({
        id: artifact,
        ownerId: space?.id ?? "",
        type: "site",
        name: "Secret EU plan",
        state: "active",
        accessMode: "public",
        expiresAt: NOW + 86_400_000,
      });
    const result = await preview({
      action: "suspend-artifact",
      artifactId: artifact,
      abuseReason: "spam",
      ...WHY,
      reportId: "rep_x",
    });
    const managers = result.json.notices?.[0]?.text ?? "";
    expect(managers).toContain(`/artifacts/${artifact}?workspace=${slug}`);
    expect(managers).not.toContain("Secret EU plan");
    const withheldFile = await preview({
      action: "withhold-attachment",
      artifactId: artifact,
      attachmentId: "att_x",
      abuseReason: "spam",
      ...WHY,
    });
    expect(withheldFile.json.notices?.[0]?.text).toContain(`?workspace=${slug}`);
    // send-statement sends only about an open suspension, as the command does.
    await db()
      .insert(schema.ownerBrands)
      .values({ ownerId: space?.id ?? "", name: "Acme", accentColor: "#1a2b3c", updatedAt: NOW });
    const suspendBrand = ["suspend-brand", space?.id ?? "", "--reason", "spam", ...WHY_ARGS];
    expect((await cli([...suspendBrand, "--withhold-notice"])).exitCode).toBe(0);
    const suspendAccount = ["suspend-account", admin, "--reason", "spam", ...WHY_ARGS];
    expect((await cli([...suspendAccount, "--withhold-notice"])).exitCode).toBe(0);
    const brand = await preview({
      action: "send-statement",
      targetKind: "brand",
      targetId: space?.id ?? "",
      statement: { facts: "Brand facts.", ground: "Brand ground.", source: "notice" },
    });
    expect(brand.json.notices?.[0]?.text).toContain(`/branding?workspace=${slug}`);
    const brandSuspension = await preview({
      action: "suspend-brand",
      ownerId: space?.id ?? "",
      abuseReason: "impersonation",
      ...WHY,
    });
    expect(brandSuspension.json.notices?.[0]?.text).toContain(`/branding?workspace=${slug}`);
    const account = await preview({
      action: "send-statement",
      targetKind: "account",
      targetId: admin,
      statement: { facts: "Account facts.", ground: "Account ground." },
    });
    expect(account.json.notices?.[0]?.text).toContain("Account facts.");
    expect(
      (await preview({ action: "reinstate-account", userId: admin, facts: LIFT })).json.notices?.[0]
        ?.text,
    ).toContain(LIFT);
    const missingFile = await preview({
      action: "withhold-attachment",
      artifactId: "zzzzzzzzzz",
      attachmentId: "att_x",
      abuseReason: "spam",
      ...WHY,
    });
    expect(missingFile.status).toBe(404);
    const missingStatement = await preview({
      action: "send-statement",
      targetKind: "artifact",
      targetId: "zzzzzzzzzz",
    });
    expect(missingStatement.status).toBe(404);
    const missingRequest = await preview({
      action: "data-rights-resolve",
      requestId: "drr_none",
      region: "eu",
      retry: true,
    });
    expect(missingRequest.status).toBe(404);
  });

  it("links the production dashboard and content domain when the Worker names none", async () => {
    const { report: id, artifact } = await report();
    const { APP_ORIGIN: _app, CONTENT_DOMAIN: _content, ...unnamed } = env as unknown as Env;
    const response = await worker.fetch(
      post(
        "/api/actions/preview",
        body({ action: "resolve-report", reportId: id, status: "actioned" }),
        await token(),
      ),
      unnamed,
    );
    const json = (await response.json()) as { notices: { text: string }[] };
    expect(json.notices[0]?.text).toContain(`https://${artifact}.portifact.dev`);
    const withheld = await call(
      post(
        "/api/actions/preview",
        body({ action: "resolve-report", reportId: id, status: "actioned", withholdNotice: true }),
        await token(),
      ),
    );
    expect(await withheld.json()).toEqual({ notices: [], confirm: "resolve", target: id });
  });

  it("answers not found for a target that does not exist, and refuses a bad request", async () => {
    expect(
      (
        await preview({
          action: "suspend-artifact",
          artifactId: "zzzzzzzzzz",
          abuseReason: "spam",
          ...WHY,
        })
      ).status,
    ).toBe(404);
    expect(
      (await preview({ action: "resolve-report", reportId: "rep_none", status: "actioned" }))
        .status,
    ).toBe(404);
    const bad = await call(post("/api/actions/preview", "{}", await token()));
    expect(bad.status).toBe(400);
  });
});
