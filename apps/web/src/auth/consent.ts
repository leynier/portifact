// The consent page: shows which client asks for what, on which resource and where the
// browser returns, lets the person choose which of the requested scopes it gets, then sends the
// decision with the signed authorization request and the chosen scopes (decision 0001, addendum
// of 2026-12-06). Everything that came from the client is written as text, never as HTML.
import { createCheckbox, createCheckboxGroup } from "@portifact/ui/checkbox";
import { type Api, currentUserEmail, field } from "./api.ts";
import { byId, fillList, hideSummary, showSummary, whileBusy } from "./dom.ts";
import type { PageEnv } from "./login.ts";
import { messages } from "./messages.ts";
import { signedOAuthQuery, singleParam } from "./query.ts";
import {
  type ConsentChoices,
  choosesSomething,
  chosenScope,
  consentChoices,
  describeResource,
} from "./scopes.ts";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export async function setupConsent(doc: Document, env: PageEnv): Promise<void> {
  const { api, location } = env;
  const summary = byId(doc, "error-summary");
  const query = signedOAuthQuery(location.search);
  const clientId = query && singleParam(query, "client_id");
  if (!query || !clientId) {
    showSummary(summary, messages.consentMissing);
    return;
  }

  const email = await currentUserEmail(api);
  if (!email) {
    // Signing in with the same signed request resumes the authorization.
    location.assign(`/login${location.search}`);
    return;
  }

  const byClient = new URLSearchParams({ client_id: clientId });
  const [client, granted] = await Promise.all([
    api.get(`/oauth2/public-client?${byClient}`),
    grantedScopes(api, byClient),
  ]);
  if (client.status !== 200) {
    showSummary(summary, client.status === 0 ? messages.network : messages.consentClientUnknown);
    return;
  }
  if (!granted.ok) {
    // Without them, accepting could take back what the person gave before.
    showSummary(summary, granted.network ? messages.network : messages.unexpected);
    return;
  }

  byId(doc, "client-name").textContent = field(client.body, "client_name") ?? clientId;
  byId(doc, "signed-in-email").textContent = messages.signedInAs(email);
  const metadataHost = httpsHost(clientId);
  if (metadataHost) {
    byId(doc, "client-domain").textContent = metadataHost;
    byId(doc, "client-domain-row").hidden = false;
  }
  const redirectUri = singleParam(query, "redirect_uri");
  const redirectHost = redirectUri ? hostOf(redirectUri) : undefined;
  if (redirectHost) {
    byId(doc, "redirect").textContent = messages.redirectHost(redirectHost);
    byId(doc, "loopback-warning").hidden = !LOOPBACK_HOSTS.has(redirectHost.replace(/:\d+$/, ""));
  }
  const resource = singleParam(query, "resource");
  byId(doc, "resource").textContent = resource ? describeResource(resource, env.origin) : "";
  byId(doc, "resource-row").hidden = !resource;
  const requested = singleParam(query, "scope") ?? "";
  const choices = consentChoices(requested, granted.scopes);
  renderChoices(doc, choices);
  byId(doc, "request").hidden = false;

  const decide = (accept: boolean) => async (event: Event) => {
    hideSummary(summary);
    const chosen = chosenScopes(doc);
    if (accept && !choosesSomething(requested, chosen)) {
      showSummary(summary, messages.consentChooseOne);
      return;
    }
    const button = event.currentTarget as HTMLButtonElement;
    const decision = accept
      ? { accept, oauth_query: query, scope: chosenScope(requested, chosen) }
      : { accept, oauth_query: query };
    const response = await whileBusy(button, () => api.post("/oauth2/consent", decision));
    const url = field(response.body, "url");
    if (response.status === 200 && url) {
      location.assign(url);
      return;
    }
    showSummary(summary, response.status === 0 ? messages.network : messages.unexpected);
  };
  byId(doc, "allow").addEventListener("click", decide(true));
  byId(doc, "deny").addEventListener("click", decide(false));
}

const SCOPE_INPUT = "scope";

/** The scopes the person already gave this client, which open checked. */
async function grantedScopes(
  api: Api,
  byClient: URLSearchParams,
): Promise<{ ok: true; scopes: string[] } | { ok: false; network: boolean }> {
  const response = await api.get(`/granted-scopes?${byClient}`);
  const scopes = (response.body as { scopes?: unknown } | null)?.scopes;
  if (response.status !== 200 || !Array.isArray(scopes)) {
    return { ok: false, network: response.status === 0 };
  }
  return { ok: true, scopes: scopes.filter((item): item is string => typeof item === "string") };
}

/** One fieldset of checkboxes per group, and the scopes that come without a choice. */
function renderChoices(doc: Document, choices: ConsentChoices): void {
  byId(doc, "scope-groups").replaceChildren(
    ...choices.groups.map((group) =>
      createCheckboxGroup(
        doc,
        group.legend,
        group.choices.map((choice) =>
          createCheckbox(doc, {
            id: `scope-${choice.scope.replace(":", "-")}`,
            name: SCOPE_INPUT,
            value: choice.scope,
            label: choice.label,
            hint: choice.locked ? messages.requiredScopeHint : undefined,
            checked: choice.checked,
            locked: choice.locked,
          }),
        ),
      ),
    ),
  );
  fillList(
    byId(doc, "scopes"),
    choices.included.map((item) => item.label),
  );
  byId(doc, "included-row").hidden = choices.included.length === 0;
}

function chosenScopes(doc: Document): Set<string> {
  const boxes = byId(doc, "scope-groups").querySelectorAll<HTMLInputElement>(
    `input[name="${SCOPE_INPUT}"]`,
  );
  return new Set([...boxes].filter((box) => box.checked).map((box) => box.value));
}

/** The host of a Client ID Metadata Document URL, or undefined for an opaque client_id. */
function httpsHost(clientId: string): string | undefined {
  if (!clientId.startsWith("https://")) return undefined;
  return hostOf(clientId);
}

function hostOf(value: string): string | undefined {
  try {
    return new URL(value).host;
  } catch {
    return undefined;
  }
}
