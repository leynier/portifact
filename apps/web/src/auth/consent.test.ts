// @vitest-environment happy-dom
import { PRODUCT_SCOPES } from "@portifact/contracts/scopes";
import { beforeEach, describe, expect, it } from "vitest";
import { setupConsent } from "./consent.ts";
import { messages } from "./messages.ts";
import { chosenScope, consentChoices, SCOPE_GROUPS } from "./scopes.ts";
import {
  element,
  type FakeApi,
  type FakeLocation,
  fakeApi,
  fakeLocation,
  loadPage,
  ORIGIN,
  pageEnv,
  session,
  settle,
} from "./test-page.ts";

let api: FakeApi;
let location: FakeLocation;

function consentSearch(values: Record<string, string>, extra = ""): string {
  const params = new URLSearchParams({ ...values, sig: "s1" });
  for (const name of [...Object.keys(values), "ba_param"]) params.append("ba_param", name);
  return `?${params}${extra}`;
}

const MCP_REQUEST = {
  client_id: "dcr-client",
  redirect_uri: "http://127.0.0.1:53111/callback",
  scope: "artifacts:read artifacts:write offline_access",
  resource: `${ORIGIN}/mcp`,
  state: "s",
};

async function open(search: string) {
  location = fakeLocation(search);
  await setupConsent(document, pageEnv(api, location));
}

const EVERY = { ...MCP_REQUEST, scope: `${PRODUCT_SCOPES.join(" ")} offline_access` };

function boxes(): HTMLInputElement[] {
  return [...element("scope-groups").querySelectorAll<HTMLInputElement>('input[type="checkbox"]')];
}

function box(scope: string): HTMLInputElement {
  const found = boxes().find((item) => item.value === scope);
  if (!found) throw new Error(`no checkbox for ${scope}`);
  return found;
}

function labelOf(scope: string): string | null | undefined {
  return document.querySelector(`label[for="${box(scope).id}"]`)?.textContent;
}

function checked(): string[] {
  return boxes()
    .filter((item) => item.checked)
    .map((item) => item.value);
}

async function allow(): Promise<unknown> {
  element("allow").click();
  await settle();
  return api.calls.at(-1)?.body;
}

beforeEach(() => {
  loadPage("consent");
  api = fakeApi();
  api.on("GET", "/get-session", session("ada@example.test"));
  api.on("GET", "/oauth2/public-client?client_id=dcr-client", {
    status: 200,
    body: { client_id: "dcr-client", client_name: "Example <b>MCP</b> client" },
  });
  api.on("GET", "/granted-scopes?client_id=dcr-client", {
    status: 200,
    body: { scopes: [], revision: null },
  });
  api.on("POST", "/oauth2/consent", (body) => ({
    status: 200,
    body: {
      redirect: true,
      url: (body as { accept: boolean }).accept
        ? "http://127.0.0.1:53111/callback?code=c&state=s"
        : "http://127.0.0.1:53111/callback?error=access_denied&state=s",
    },
  }));
});

describe("consent page", () => {
  it("shows the client, resource, scopes, return host and a loopback warning", async () => {
    await open(consentSearch(MCP_REQUEST));
    expect(element("request").hidden).toBe(false);
    // Client-supplied text is shown as text, never parsed as HTML.
    expect(element("client-name").textContent).toBe("Example <b>MCP</b> client");
    expect(element("client-name").querySelector("b")).toBeNull();
    expect(element("resource").textContent).toBe("Portifact MCP");
    expect(boxes().map((box) => [box.value, box.checked])).toEqual([
      ["artifacts:read", true],
      ["artifacts:write", true],
    ]);
    expect(labelOf("artifacts:write")).toBe("Publish and update artifacts");
    expect([...element("scopes").querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "Stay connected until you revoke access",
    ]);
    expect(element("included-row").hidden).toBe(false);
    expect(element("redirect").textContent).toBe(messages.redirectHost("127.0.0.1:53111"));
    expect(element("loopback-warning").hidden).toBe(false);
    expect(element("client-domain-row").hidden).toBe(true);
    expect(element("signed-in-email").textContent).toBe(messages.signedInAs("ada@example.test"));
  });

  it("sends the signed request back on allow and follows the client's callback", async () => {
    const search = consentSearch(MCP_REQUEST, "&unsigned=1");
    await open(search);
    element("allow").click();
    await settle();
    const call = api.calls.at(-1);
    expect(call?.path).toBe("/oauth2/consent");
    expect(call?.body).toMatchObject({
      accept: true,
      scope: "artifacts:read artifacts:write offline_access",
    });
    const { oauth_query: oauthQuery } = (call?.body ?? {}) as { oauth_query?: string };
    const sent = new URLSearchParams(oauthQuery);
    expect(sent.get("client_id")).toBe("dcr-client");
    expect(sent.has("unsigned")).toBe(false);
    expect(location.assigned).toEqual(["http://127.0.0.1:53111/callback?code=c&state=s"]);
  });

  it("names the account it showed and the grant it read with an allow", async () => {
    api.on("GET", "/granted-scopes?client_id=dcr-client", {
      status: 200,
      body: { scopes: ["artifacts:read"], revision: "r1" },
    });
    await open(consentSearch(MCP_REQUEST));
    expect(await allow()).toMatchObject({
      consent_user_id: "user-ada@example.test",
      consent_revision: "r1",
    });
  });

  it("sends an account without the current terms to the login page with the same request", async () => {
    api.on("GET", "/get-session", session("ada@example.test", null));
    const search = consentSearch(MCP_REQUEST);
    await open(search);
    expect(location.assigned).toEqual([`/login${search}`]);
    expect(element("request").hidden).toBe(true);
    expect(api.calls.map((call) => call.path)).not.toContain(
      "/granted-scopes?client_id=dcr-client",
    );
  });

  it("explains a decision refused for another account or a later decision", async () => {
    await open(consentSearch(MCP_REQUEST));
    api.on("POST", "/oauth2/consent", {
      status: 403,
      body: { error: { code: "forbidden", message: "x" } },
    });
    await allow();
    expect(element("error-summary").textContent).toBe(messages.consentOtherAccount);

    api.on("POST", "/oauth2/consent", {
      status: 409,
      body: { error: { code: "version_conflict", message: "x" } },
    });
    await allow();
    expect(element("error-summary").textContent).toBe(messages.consentOutdated);
    expect(location.assigned).toEqual([]);
  });

  it("sends a decision refused for the terms to the login page", async () => {
    const search = consentSearch(MCP_REQUEST);
    await open(search);
    api.on("POST", "/oauth2/consent", {
      status: 403,
      body: { error: { code: "terms_not_accepted", message: "x" } },
    });
    await allow();
    expect(location.assigned).toEqual([`/login${search}`]);
  });

  it("sends a denial and follows the client's callback", async () => {
    await open(consentSearch(MCP_REQUEST));
    element("deny").click();
    await settle();
    expect(api.calls.at(-1)?.body).toMatchObject({ accept: false });
    expect(api.calls.at(-1)?.body).not.toHaveProperty("scope");
    expect(location.assigned).toEqual([
      "http://127.0.0.1:53111/callback?error=access_denied&state=s",
    ]);
  });

  it("names the domain that publishes a client metadata document", async () => {
    const clientId = "https://claude.ai/oauth/claude-code-client-metadata";
    api.on("GET", `/oauth2/public-client?${new URLSearchParams({ client_id: clientId })}`, {
      status: 200,
      body: { client_id: clientId, client_name: "Claude Code" },
    });
    api.on("GET", `/granted-scopes?${new URLSearchParams({ client_id: clientId })}`, {
      status: 200,
      body: { scopes: [], revision: null },
    });
    await open(
      consentSearch({
        ...MCP_REQUEST,
        client_id: clientId,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      }),
    );
    expect(element("client-name").textContent).toBe("Claude Code");
    expect(element("client-domain").textContent).toBe("claude.ai");
    expect(element("client-domain-row").hidden).toBe(false);
    expect(element("redirect").textContent).toBe(messages.redirectHost("claude.ai"));
    expect(element("loopback-warning").hidden).toBe(true);
  });

  it("falls back to the client ID and hides missing details", async () => {
    api.on("GET", "/oauth2/public-client?client_id=dcr-client", {
      status: 200,
      body: { client_id: "dcr-client" },
    });
    await open(consentSearch({ client_id: "dcr-client", redirect_uri: "not a url" }));
    expect(element("client-name").textContent).toBe("dcr-client");
    expect(element("resource-row").hidden).toBe(true);
    expect(element("redirect").textContent).toBe("");
    expect(element("scopes").children).toHaveLength(0);
    expect(element("included-row").hidden).toBe(true);
    expect(boxes()).toHaveLength(0);
  });

  it("refuses to render without a signed authorization request", async () => {
    await open("?client_id=dcr-client");
    expect(element("error-summary").textContent).toBe(messages.consentMissing);
    expect(element("request").hidden).toBe(true);
    loadPage("consent");
    await open(consentSearch({ scope: "artifacts:read" }));
    expect(element("error-summary").textContent).toBe(messages.consentMissing);
  });

  it("does not trust a repeated client_id", async () => {
    await open(
      consentSearch(MCP_REQUEST).replace(
        "client_id=dcr-client",
        "client_id=dcr-client&client_id=other",
      ),
    );
    expect(element("error-summary").textContent).toBe(messages.consentMissing);
  });

  it("sends a visitor without a session to sign in with the same request", async () => {
    api.on("GET", "/get-session", { status: 200, body: null });
    const search = consentSearch(MCP_REQUEST);
    await open(search);
    expect(location.assigned).toEqual([`/login${search}`]);
  });

  it("explains an unknown or disabled client and offers no decision", async () => {
    api.on("GET", "/oauth2/public-client?client_id=dcr-client", { status: 404, body: null });
    await open(consentSearch(MCP_REQUEST));
    expect(element("error-summary").textContent).toBe(messages.consentClientUnknown);
    expect(element("request").hidden).toBe(true);
  });

  it("explains when Portifact cannot be reached", async () => {
    api.on("GET", "/oauth2/public-client?client_id=dcr-client", { status: 0, body: null });
    await open(consentSearch(MCP_REQUEST));
    expect(element("error-summary").textContent).toBe(messages.network);
  });

  it("reports a decision that failed", async () => {
    api.on("POST", "/oauth2/consent", { status: 400, body: { error: "invalid_signature" } });
    await open(consentSearch(MCP_REQUEST));
    element("allow").click();
    await settle();
    expect(element("error-summary").textContent).toBe(messages.unexpected);
    expect(location.assigned).toEqual([]);

    api.on("POST", "/oauth2/consent", { status: 0, body: null });
    element("allow").click();
    await settle();
    expect(element("error-summary").textContent).toBe(messages.network);
  });

  it("groups every scope a client asks for, with reading and publishing on by default", async () => {
    await open(consentSearch(EVERY));
    const legends = [...document.querySelectorAll("#scope-groups fieldset > legend")].map(
      (legend) => legend.textContent,
    );
    expect(legends).toEqual([
      messages.scopeGroups.artifacts,
      messages.scopeGroups.comments,
      messages.scopeGroups.data,
    ]);
    expect(boxes().map((item) => item.value)).toEqual(
      SCOPE_GROUPS.flatMap((group) => group.scopes),
    );
    expect(checked()).toEqual(["artifacts:read", "artifacts:write"]);
    expect(await allow()).toMatchObject({
      accept: true,
      scope: "artifacts:read artifacts:write offline_access",
    });
  });

  it("locks reading on and explains why", async () => {
    await open(consentSearch(EVERY));
    const read = box("artifacts:read");
    expect(read.getAttribute("aria-disabled")).toBe("true");
    expect(read.disabled).toBe(false);
    const hint = document.getElementById(read.getAttribute("aria-describedby") ?? "");
    expect(hint?.textContent).toBe(messages.requiredScopeHint);
    read.click();
    expect(read.checked).toBe(true);
    read.click();
    expect(read.checked).toBe(true);
    expect(box("artifacts:write").hasAttribute("aria-disabled")).toBe(false);
  });

  it("posts only what the person turned on", async () => {
    await open(consentSearch(EVERY));
    box("artifacts:write").click();
    box("artifacts:delete").click();
    box("annotations:read").click();
    box("data:write").click();
    box("data:write").click();
    expect(await allow()).toMatchObject({
      scope: "artifacts:read artifacts:delete annotations:read offline_access",
    });
  });

  it("keeps on what the person already gave this client", async () => {
    api.on("GET", "/granted-scopes?client_id=dcr-client", {
      status: 200,
      body: {
        scopes: ["artifacts:read", "artifacts:share", "data:read", "credentials:manage"],
        revision: "r1",
      },
    });
    await open(consentSearch(EVERY));
    expect(checked()).toEqual([
      "artifacts:read",
      "artifacts:write",
      "artifacts:share",
      "data:read",
    ]);
    expect(api.calls.map((call) => call.path)).toContain("/granted-scopes?client_id=dcr-client");
  });

  it("turns on each scope of a narrower request, as after a step-up", async () => {
    await open(
      consentSearch({
        ...MCP_REQUEST,
        scope: "artifacts:read artifacts:write offline_access artifacts:delete",
      }),
    );
    expect(checked()).toEqual(["artifacts:read", "artifacts:write", "artifacts:delete"]);
    expect(await allow()).toMatchObject({
      scope: "artifacts:read artifacts:write offline_access artifacts:delete",
    });
  });

  it("asks for at least one scope when reading was not requested and everything is off", async () => {
    await open(consentSearch({ ...MCP_REQUEST, scope: "annotations:read annotations:write" }));
    expect(boxes().some((item) => item.getAttribute("aria-disabled") === "true")).toBe(false);
    expect(element("included-row").hidden).toBe(true);
    box("annotations:read").click();
    box("annotations:write").click();
    const before = api.calls.length;
    element("allow").click();
    await settle();
    expect(element("error-summary").textContent).toBe(messages.consentChooseOne);
    expect(api.calls).toHaveLength(before);
    box("annotations:write").click();
    expect(await allow()).toMatchObject({ scope: "annotations:write" });
  });

  it("shows scopes that are not a choice by name and always sends them", async () => {
    await open(consentSearch({ ...MCP_REQUEST, scope: "artifacts:read future:scope" }));
    expect([...element("scopes").querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      messages.unknownScope("future:scope"),
    ]);
    expect(await allow()).toMatchObject({ scope: "artifacts:read future:scope" });
  });

  it("offers no decision when the earlier grants cannot be read", async () => {
    api.on("GET", "/granted-scopes?client_id=dcr-client", { status: 500, body: null });
    await open(consentSearch(MCP_REQUEST));
    expect(element("error-summary").textContent).toBe(messages.unexpected);
    expect(element("request").hidden).toBe(true);

    loadPage("consent");
    api.on("GET", "/granted-scopes?client_id=dcr-client", { status: 0, body: null });
    await open(consentSearch(MCP_REQUEST));
    expect(element("error-summary").textContent).toBe(messages.network);

    loadPage("consent");
    api.on("GET", "/granted-scopes?client_id=dcr-client", { status: 200, body: { scopes: "x" } });
    await open(consentSearch(MCP_REQUEST));
    expect(element("request").hidden).toBe(true);
  });
});

describe("consent choices", () => {
  it("groups each product scope exactly once", () => {
    const grouped = SCOPE_GROUPS.flatMap((group) => group.scopes);
    expect([...grouped].sort()).toEqual([...PRODUCT_SCOPES].sort());
  });

  it("drops duplicates, keeps the request's order when posting and never adds a scope", () => {
    const scope = "offline_access artifacts:write artifacts:read artifacts:write";
    const choices = consentChoices(scope, []);
    expect(choices.groups[0]?.choices.map((choice) => choice.scope)).toEqual([
      "artifacts:read",
      "artifacts:write",
    ]);
    expect(choices.included.map((item) => item.scope)).toEqual(["offline_access"]);
    expect(chosenScope(scope, new Set(["artifacts:read", "data:write"]))).toBe(
      "offline_access artifacts:read",
    );
  });

  it("keeps an earlier grant only when the client asks for it again", () => {
    const choices = consentChoices("artifacts:read artifacts:write", ["artifacts:delete"]);
    expect(choices.groups.flatMap((group) => group.choices.map((choice) => choice.scope))).toEqual([
      "artifacts:read",
      "artifacts:write",
    ]);
  });
});
