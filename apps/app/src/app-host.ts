// app.portifact.com: the dashboard, identity, the OAuth authorization server, protected
// resource metadata and the auth pages. Every path not listed here answers 404.
import {
  ArtifactId,
  DEFAULT_REGION,
  previewHost,
  type Region,
  requestContextOf,
  SHARE_ENTRY_PATH,
  TokenPrincipal,
  TURNSTILE_ORIGIN,
  TURNSTILE_SITE_KEY_META,
} from "@portifact/contracts";
import { isLocale } from "@portifact/contracts/locales";
import { THEME_SCRIPT_HASH } from "@portifact/contracts/theme";
import { baseEnv, withRequestContext } from "@portifact/db";
import {
  attachmentsEnabled,
  needsTermsAcceptance,
  suggestionsEnabled,
  viewerFrameOrigin,
} from "@portifact/domain";
import { DOCUMENT_STYLESHEET } from "@portifact/render";
import { customDomainsServing, getViewerArtifact } from "@portifact/services";
import { Hono } from "hono";
import { hasSessionCookie, type SessionLookup } from "./api/access.ts";
import { type AccountSessionLookup, accountRoutes } from "./api/account.ts";
import { auditStreamRoutes } from "./api/audit-streams.ts";
import { anonymousGrantRoutes } from "./api/data-anonymous.ts";
import { githubOidcRoutes } from "./api/github-oidc.ts";
import { integrationRoutes } from "./api/integrations.ts";
import { noticeRoutes } from "./api/notices.ts";
import { r2Presigner, storageEndpoint } from "./api/presign.ts";
import { reportRoutes } from "./api/reports.ts";
import { reviewRoutes } from "./api/review.ts";
import { apiRoutes } from "./api/routes.ts";
import { shareOpenRoutes } from "./api/share-links.ts";
import { tokenRoutes } from "./api/tokens.ts";
import { invitationSender, workspaceRoutes } from "./api/workspaces.ts";
import { type Auth, createAuth } from "./auth/auth.ts";
import { API_CHALLENGE_SCOPES, authUrls, MCP_CLIENT_SCOPES } from "./auth/config.ts";
import { recordToken, sessionOf } from "./auth/credentials.ts";
import type { AuthDeps } from "./auth/deps.ts";
import {
  authorizeResourceRequest,
  type Introspect,
  type IntrospectionPayload,
  type ProtectedResource,
  protectedResourceMetadata,
} from "./auth/resource.ts";
import { authRoutes } from "./auth/routes.ts";
import type { Env } from "./env.ts";
import { notifyReview, reviewMutation } from "./live-review.ts";
import { mcpRoutes } from "./mcp/routes.ts";
import { readRoutes } from "./read.ts";
import { artifactDb } from "./regions.ts";
import { scimRoutes } from "./scim.ts";
import { slackEventRoutes } from "./slack.ts";

/**
 * Pages built by apps/web and served from static assets on this host only: the auth pages, the
 * public abuse report form and the page of comment notice unsubscribe links.
 */
export const AUTH_PAGES = ["/login", "/device", "/consent", "/report", "/unsubscribe"] as const;

/** The query parameter through which a link asks a page for a language (apps/web, src/i18n). */
export const LOCALE_PARAM = "lang";

/** The dashboard SPA, built by apps/web as dashboard.html and served on this host only. */
export const DASHBOARD_PAGE = "/dashboard";

/**
 * Client routes of the dashboard (apps/web/src/dashboard/router.tsx). Each one serves the SPA;
 * any other path keeps answering 404, so a typo never looks like an empty dashboard.
 */
export const DASHBOARD_ROUTES = [
  "/",
  "/publish",
  "/artifacts/:artifactId",
  "/artifacts/:artifactId/publish",
  "/artifacts/:artifactId/edit",
  "/artifacts/:artifactId/history",
  "/profile",
  "/apps",
  "/inbox",
  "/usage",
  "/plan",
  "/data",
  // Artifact data (decision 0026): "Data you shared" and the consent control's page.
  "/shared-data",
  "/webhooks",
  "/integrations",
  "/branding",
  "/settings",
  "/members",
  "/groups",
  "/policies",
  "/audit",
  "/service-tokens",
  // The old account page; the dashboard sends it on to the page that holds each section now.
  "/account",
] as const;

/**
 * The viewer with the Portifact bar (apps/web/src/dashboard/screens/viewer.tsx), where top-level
 * visits to an artifact's pages land. It is a route of the dashboard SPA but is served with or
 * without a session: anonymous visitors of a public artifact see it too.
 */
export const VIEWER_ROUTE = "/view/:artifactId";

/**
 * The invitation page (premium plan T1), where an invitation email's link lands. Served with or
 * without a session: signed out, the page explains the invitation and sends the person through
 * sign-in itself, so the token, which the link carries in its fragment, never travels in a
 * `next` parameter.
 */
export const INVITATION_ROUTE = "/invitations";

/**
 * The consent control's page of artifact data (decision 0026, "The grant"). Served with or
 * without a session since delivery 9: signed out, it offers anonymous writing where the artifact's
 * owner opened it (behind the human check) and a way to sign in, which comes back here.
 */
export const DATA_GRANT_ROUTE = "/data/grant";

/** Static files the auth pages load. Hashed bundles under /assets/ skip the Worker. */
const STATIC_FILES = ["/favicon.svg", "/favicon.ico"];

// Strict policy for the dashboard and the auth pages: only same-origin scripts, styles, images and requests,
// no framing, no plugins and no base or form targets elsewhere. The one inline script allowed is
// the theme script every page carries, by the hash of its exact text (`THEME_SCRIPT`).
export const PAGE_CSP = [
  "default-src 'none'",
  `script-src 'self' ${THEME_SCRIPT_HASH}`,
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

/**
 * The policy of a page that renders the human check (Turnstile): its script and its challenge
 * frame come from Cloudflare's challenge origin, and nothing else is added.
 */
export function withHumanCheck(policy: string): string {
  const scripts = policy.replace("script-src 'self'", `script-src 'self' ${TURNSTILE_ORIGIN}`);
  return /(^|; )frame-src /.test(scripts)
    ? scripts.replace(/(^|; )frame-src ([^;]*)/, `$1frame-src $2 ${TURNSTILE_ORIGIN}`)
    : `${scripts}; frame-src ${TURNSTILE_ORIGIN}`;
}

/** The login page's policy: the strict page policy plus the human check of new accounts. */
export const LOGIN_CSP = withHumanCheck(PAGE_CSP);

/** The share link entry page, built by apps/web as share.html and served at `/s`. */
export const SHARE_PAGE = "/share";

/** The share link entry's policy: the strict page policy plus the human check of passwords. */
export const SHARE_CSP = withHumanCheck(PAGE_CSP);

/** A region's bucket name; a region bound without one is a configuration error, never a fallback. */
function requiredBucket(name: string | undefined): string {
  if (!name) throw new Error("R2_BUCKET_EU is not set for the EU region");
  return name;
}

/** The S3 endpoint of the artifacts bucket, which the dashboard uploads to and downloads from. */
export function storageOrigin(r2AccountId: string): string {
  return storageEndpoint(r2AccountId);
}

/** Every bucket endpoint the dashboard talks to: the default one, and the EU one where bound. */
export function storageOrigins(env: Pick<Env, "R2_ACCOUNT_ID" | "R2_BUCKET_EU">): string {
  const origins = [storageOrigin(env.R2_ACCOUNT_ID)];
  if (env.R2_BUCKET_EU) origins.push(storageEndpoint(env.R2_ACCOUNT_ID, "eu"));
  return origins.join(" ");
}

let stylesheetHash: Promise<string> | undefined;

/** CSP source for the one stylesheet of rendered documents, computed once per isolate. */
function documentStylesheetSource(): Promise<string> {
  stylesheetHash ??= crypto.subtle
    .digest("SHA-256", new TextEncoder().encode(DOCUMENT_STYLESHEET))
    .then((digest) => `'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`);
  return stylesheetHash;
}

/**
 * The dashboard's policy: the strict page policy plus two narrow additions. Uploads go straight
 * to the bucket's S3 endpoint and downloads are read from it, so `connect-src` names that one
 * origin. The document editor shows the server's rendering in an `iframe` with an empty
 * `sandbox` and `srcdoc`, which inherits this policy, so `style-src` allows exactly the
 * renderer's stylesheet by hash. Frames still load nothing from the network.
 */
export function dashboardPolicy(
  storage: string,
  stylesheetSource: string,
  contentDomain: string,
  /** The one artifact origin the viewer frames; every artifact origin when absent. */
  frameOrigin = `https://*.${contentDomain}`,
): string {
  const policy = PAGE_CSP.replace(
    "style-src 'self'",
    `style-src 'self' ${stylesheetSource}`,
  ).replace("connect-src 'self'", `connect-src 'self' ${storage}`);
  // The review viewer frames artifact origins. Client-side navigation keeps the policy of the
  // first page, so every dashboard route sends it. The frames are cross-site and sandboxed. It
  // also renders the human check of a visitor's first comments.
  return withHumanCheck(`${policy}; frame-src ${frameOrigin}`);
}

export async function dashboardCsp(
  env: Pick<Env, "R2_ACCOUNT_ID" | "R2_BUCKET_EU" | "CONTENT_DOMAIN" | "ATTACHMENTS_ENABLED">,
): Promise<string> {
  return withAttachmentImages(
    env,
    dashboardPolicy(storageOrigins(env), await documentStylesheetSource(), env.CONTENT_DOMAIN),
  );
}

/**
 * While comment attachments are on (decision 0029), images on comments are shown as `blob:`
 * URLs the page builds from bytes it fetched from storage and checked (size and SHA-256), so
 * `img-src` adds `blob:` and no storage or user host.
 */
function withAttachmentImages(env: Pick<Env, "ATTACHMENTS_ENABLED">, policy: string): string {
  return attachmentsEnabled(env)
    ? policy.replace("img-src 'self'", "img-src 'self' blob:")
    : policy;
}

/**
 * The viewer's policy: the dashboard's, with `frame-src` narrowed to the one artifact it shows
 * (and the human check), so its frame can never be navigated to another artifact or site, and
 * `img-src` widened to that one origin for the owner's logo. Its links to the dashboard load a
 * new page, which gets the dashboard's own policy. The frame's origin is the artifact's `.dev`
 * origin unless `frameOrigin` (from `viewerFrameOrigin`) names its custom host for a visitor who
 * may read it; the logo comes from the same origin.
 */
export async function viewerCsp(
  env: Pick<
    Env,
    | "APP_ORIGIN"
    | "R2_ACCOUNT_ID"
    | "R2_BUCKET_EU"
    | "CONTENT_DOMAIN"
    | "SUGGESTIONS_ENABLED"
    | "ATTACHMENTS_ENABLED"
  >,
  artifactId: string,
  frameOrigin = `https://${artifactId}.${env.CONTENT_DOMAIN}`,
): Promise<string> {
  // The owner's logo on a branded bar comes from that same artifact origin
  // (`/__portifact/brand/<sha256>`), so `img-src` adds exactly it and no host an owner chose.
  const branded = dashboardPolicy(
    storageOrigins(env),
    await documentStylesheetSource(),
    env.CONTENT_DOMAIN,
    frameOrigin,
  ).replace("img-src 'self'", `img-src 'self' ${frameOrigin}`);
  // Some browsers do not include wss in 'self'. Permit just this app's socket origin.
  const policy = withAttachmentImages(env, branded).replace(
    "connect-src 'self'",
    `connect-src 'self' wss://${new URL(env.APP_ORIGIN).host}`,
  );
  // While edit suggestions are on, the viewer also frames their built previews (decision 0027,
  // "Previews"), always with an empty sandbox; the reserved preview host only, never an artifact.
  if (!suggestionsEnabled(env)) return policy;
  return policy.replace(
    `frame-src ${frameOrigin}`,
    `frame-src ${frameOrigin} https://${previewHost(env.CONTENT_DOMAIN)}`,
  );
}

/**
 * The origin the viewer page frames (decision 0006): while custom domains are on, the artifact's
 * active custom host when the visitor may read the artifact, through the same lookup as the
 * viewer's API (`getViewerArtifact`); otherwise, and for everyone who may not read it, the `.dev`
 * origin, so the header never tells them whether the artifact has a domain.
 */
async function viewerFrameOriginFor(
  env: Env,
  request: Request,
  artifactId: string,
  userFor: (request: Request) => Promise<string | undefined>,
): Promise<string | undefined> {
  // The same switch as the content Worker's and every other app entry's.
  if (!customDomainsServing(env)) return undefined;
  const userId = hasSessionCookie(request.headers.get("cookie"))
    ? ((await userFor(request)) ?? null)
    : null;
  const found = await getViewerArtifact(await artifactDb(env, artifactId), {
    artifactId,
    userId,
    now: Date.now(),
    customDomains: true,
  });
  return viewerFrameOrigin({
    artifactId,
    contentDomain: env.CONTENT_DOMAIN,
    readable: found.ok,
    activeHost: found.ok ? found.value.customHost : null,
  });
}

export function createAppHost(depsFor: (env: Env) => AuthDeps) {
  // One Better Auth instance per environment object, which is stable per isolate.
  // Keyed by the Worker's own bindings, not the per-request copy that carries the request
  // context (decision 0020).
  const instances = new WeakMap<Env, Auth>();
  const authFor = (requestEnv: Env): Auth => {
    const env = baseEnv(requestEnv);
    let auth = instances.get(env);
    if (!auth) {
      auth = createAuth(env, depsFor(env));
      instances.set(env, auth);
    }
    return auth;
  };

  // Every token introspection records the token as the request's credential (decision 0021).
  const introspectFor =
    (env: Env): Introspect =>
    async (token) => {
      const payload = (await authFor(env).api.introspectBearer({
        headers: new Headers({ authorization: `Bearer ${token}` }),
      })) as IntrospectionPayload;
      recordToken(env, payload);
      return payload;
    };

  // The signed-in user behind the dashboard's session cookie, checked against D1. A session of
  // an account that has not accepted the current terms counts as none, so the dashboard sends
  // it to the login page, which asks for the acceptance.
  const sessionUserFor =
    (env: Env): SessionLookup =>
    async (request) => {
      const session = await sessionOf(authFor(env), env, request.headers);
      return session && !needsTermsAcceptance(session.user.termsVersion)
        ? session.user.id
        : undefined;
    };

  // The same session with its own ID, for the account endpoints that tell it from the others.
  const accountSessionFor =
    (env: Env): AccountSessionLookup =>
    async (request) => {
      const found = await sessionOf(authFor(env), env, request.headers);
      return found
        ? {
            userId: found.user.id,
            sessionId: found.session.id,
            termsAccepted: !needsTermsAcceptance(found.user.termsVersion),
          }
        : undefined;
    };

  // Each region's bucket signs against its own endpoint (decision 0005).
  const presignerFor = (env: Env, region: Region = DEFAULT_REGION) =>
    region === "eu"
      ? r2Presigner({
          accountId: env.R2_ACCOUNT_ID,
          bucket: requiredBucket(env.R2_BUCKET_EU),
          jurisdiction: "eu",
          accessKeyId: env.R2_ACCESS_KEY_ID_EU ?? env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY_EU ?? env.R2_SECRET_ACCESS_KEY,
        })
      : r2Presigner({
          accountId: env.R2_ACCOUNT_ID,
          bucket: env.R2_BUCKET,
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        });

  const resources = (env: Env) => {
    const urls = authUrls(env.APP_ORIGIN);
    const resource = (
      identifier: string,
      name: string,
      challengeScopes: readonly string[],
    ): ProtectedResource => ({ identifier, name, issuer: urls.issuer, challengeScopes });
    return {
      api: resource(urls.apiResource, "Portifact API", API_CHALLENGE_SCOPES),
      // Every MCP scope: the person picks what the client gets on the consent page.
      mcp: resource(urls.mcpResource, "Portifact MCP", MCP_CLIENT_SCOPES),
    };
  };

  const app = new Hono<{ Bindings: Env }>();

  // The request context (decision 0020), built once from what Cloudflare says about the request
  // and carried by every database handle built for it, so the services apply a workspace's
  // request policies where the role is decided, whatever route or tool asks.
  app.use("*", async (c, next) => {
    // Whether single sign-on is offered is this Worker's configuration: "SSO required" binds
    // only where people can sign in through a provider (decision 0021).
    c.env = withRequestContext(
      c.env,
      requestContextOf(c.req.raw, { sso: c.env.SSO_ENABLED === "true" }),
    );
    await next();
  });

  app.use("*", async (c, next) => {
    await next();
    if (c.res.status === 101) return;
    if (c.res.ok && ["POST", "PUT", "DELETE", "PATCH"].includes(c.req.method)) {
      const event = reviewMutation(c.req.path);
      if (event) await notifyReview(c.env, event.id, event.kind);
    }
    // Responses from assets and redirects have immutable headers; copy before setting.
    c.res = new Response(c.res.body, c.res);
    c.res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    c.res.headers.set("X-Content-Type-Options", "nosniff");
    c.res.headers.set("X-Frame-Options", "DENY");
    // No app URL (codes, states, artifact IDs) ever leaves as Referer, from JSON, assets or
    // pages alike. The one link that must send the app's origin, the review tab link, says so
    // itself with `referrerpolicy="origin"`.
    c.res.headers.set("Referrer-Policy", "no-referrer");
  });

  // RFC 9728 protected resource metadata, with the path of each resource inserted.
  app.get("/.well-known/oauth-protected-resource/mcp", (c) =>
    c.json(protectedResourceMetadata(resources(c.env).mcp)),
  );
  app.get("/.well-known/oauth-protected-resource/api/v1", (c) =>
    c.json(protectedResourceMetadata(resources(c.env).api)),
  );

  // RFC 8414 authorization server metadata for the issuer path. Better Auth answers it.
  app.on(["GET", "HEAD"], "/.well-known/oauth-authorization-server/api/auth", (c) =>
    authFor(c.env).handler(c.req.raw),
  );

  app.route(
    "/",
    authRoutes(authFor, (env) => depsFor(env).siteverify),
  );
  app.route(
    "/",
    apiRoutes({
      introspect: introspectFor,
      resource: (env) => resources(env).api,
      session: sessionUserFor,
      presigner: presignerFor,
      siteverify: (env) => depsFor(env).siteverify,
      multipart: (env) => depsFor(env).multipart,
      domains: (env) => depsFor(env).domains,
      accountSession: accountSessionFor,
      now: () => Date.now(),
    }),
  );
  app.route(
    "/",
    accountRoutes({
      session: accountSessionFor,
      signOutOthers: (env) => async (request) => {
        await authFor(env).api.revokeOtherSessions({ headers: request.headers });
      },
      email: (env) => depsFor(env).email,
      now: () => Date.now(),
    }),
  );
  app.route(
    "/",
    tokenRoutes({
      introspect: introspectFor,
      resource: (env) => resources(env).api,
      now: () => Date.now(),
    }),
  );
  app.route(
    "/",
    workspaceRoutes({
      session: sessionUserFor,
      email: (env) => depsFor(env).email,
      dns: (env) => depsFor(env).emailDomains ?? null,
      ssoFetch: (env) => (input, init) => depsFor(env).ssoFetch(input, init),
      now: () => Date.now(),
    }),
  );
  // Audit streams (decision 0019): the dashboard session only.
  app.route("/", auditStreamRoutes({ session: sessionUserFor, now: () => Date.now() }));
  // Issue connections (decision 0018): the dashboard session only.
  app.route(
    "/",
    integrationRoutes({
      session: sessionUserFor,
      fetch: (env) => (url, init) => depsFor(env).integrationFetch(url, init),
      now: () => Date.now(),
    }),
  );
  // Slack's events for a workspace's own Slack app (decision 0025): signed by the app's secret,
  // switched off (404) without SLACK_ENABLED.
  app.route(
    "/",
    slackEventRoutes({
      now: () => Date.now(),
      fetch: (env) => (url, init) => depsFor(env).integrationFetch(url, init),
    }),
  );
  // SCIM 2.0 for workspaces' directories (decision 0017), bearer-only with SCIM tokens.
  app.route(
    "/",
    scimRoutes({
      endSessions: (env) => async (userId) => {
        // Through Better Auth, so the session hooks run (decision 0004, section 6).
        await (await authFor(env).$context).internalAdapter.deleteUserSessions(userId);
      },
      invitations: (env) => invitationSender(env, depsFor(env).email),
      now: () => Date.now(),
    }),
  );
  app.route("/", reportRoutes({ now: () => Date.now() }));
  // GitHub Actions OIDC exchange (decision 0024): no credentials, switched off by default.
  app.route(
    "/",
    githubOidcRoutes({
      fetch: (env) => (input, init) => depsFor(env).githubOidcFetch(input, init),
      now: () => Date.now(),
    }),
  );
  app.route(
    "/",
    shareOpenRoutes({ siteverify: (env) => depsFor(env).siteverify, now: () => Date.now() }),
  );
  // Anonymous grants of artifact data (decision 0026, delivery 9): no credentials, switched off.
  app.route(
    "/",
    anonymousGrantRoutes({ siteverify: (env) => depsFor(env).siteverify, now: () => Date.now() }),
  );
  app.route("/", noticeRoutes({ now: () => Date.now() }));
  app.route("/", readRoutes(authFor));
  app.route(
    "/",
    reviewRoutes({
      session: accountSessionFor,
      viewer: sessionUserFor,
      now: () => Date.now(),
    }),
  );

  // Who the token belongs to. Any valid API token works; no scope is needed.
  app.get("/api/v1/me", async (c) => {
    const decision = await authorizeResourceRequest(
      introspectFor(c.env),
      c.req.raw,
      resources(c.env).api,
      [],
    );
    if (!decision.ok) return decision.response;
    c.header("Cache-Control", "no-store");
    return c.json(TokenPrincipal.parse(decision.principal));
  });

  app.route(
    "/",
    mcpRoutes({
      introspect: introspectFor,
      resource: (env) => resources(env).mcp,
      presigner: presignerFor,
      siteverify: (env) => depsFor(env).siteverify,
      multipart: (env) => depsFor(env).multipart,
      domains: (env) => depsFor(env).domains,
      now: () => Date.now(),
    }),
  );

  // The landing's "Sign in" link points at the root. Without a session the visitor goes to the
  // login page, which comes back here after signing in.
  for (const route of DASHBOARD_ROUTES) {
    app.get(route, async (c) => {
      c.header("Cache-Control", "no-store");
      if (!(await sessionUserFor(c.env)(c.req.raw))) {
        const url = new URL(c.req.url);
        const next = `${url.pathname}${url.search}`;
        const login = new URLSearchParams({ next });
        // A language asked for on the way in (the landing's links) applies to the login page too.
        const lang = url.searchParams.get(LOCALE_PARAM);
        if (isLocale(lang)) login.set(LOCALE_PARAM, lang);
        return c.redirect(`/login?${login}`, 302);
      }
      return withSiteKey(
        trustedPage(
          await c.env.ASSETS.fetch(new Request(new URL(DASHBOARD_PAGE, c.req.url))),
          await dashboardCsp(c.env),
        ),
        c.env.TURNSTILE_SITE_KEY,
      );
    });
  }

  // The viewer is the dashboard SPA with or without a session; the page itself holds nothing.
  // Never indexed: crawlers get the artifact itself on its own origin (docs/security.md).
  app.get(VIEWER_ROUTE, async (c) => {
    const artifactId = c.req.param("artifactId");
    if (!ArtifactId.safeParse(artifactId).success) return c.notFound();
    const page = trustedPage(
      await c.env.ASSETS.fetch(new Request(new URL(DASHBOARD_PAGE, c.req.url))),
      await viewerCsp(
        c.env,
        artifactId,
        await viewerFrameOriginFor(c.env, c.req.raw, artifactId, sessionUserFor(c.env)),
      ),
    );
    page.headers.set("X-Robots-Tag", "noindex");
    return withSiteKey(page, c.env.TURNSTILE_SITE_KEY);
  });

  app.get(DATA_GRANT_ROUTE, async (c) => {
    c.header("Cache-Control", "no-store");
    const page = trustedPage(
      await c.env.ASSETS.fetch(new Request(new URL(DASHBOARD_PAGE, c.req.url))),
      await dashboardCsp(c.env),
    );
    page.headers.set("X-Robots-Tag", "noindex");
    return withSiteKey(page, c.env.TURNSTILE_SITE_KEY);
  });

  app.get(INVITATION_ROUTE, async (c) => {
    c.header("Cache-Control", "no-store");
    const page = trustedPage(
      await c.env.ASSETS.fetch(new Request(new URL(DASHBOARD_PAGE, c.req.url))),
      await dashboardCsp(c.env),
    );
    page.headers.set("X-Robots-Tag", "noindex");
    return withSiteKey(page, c.env.TURNSTILE_SITE_KEY);
  });

  // The review viewer became the viewer; old links keep working.
  app.get("/review/:artifactId", (c) => {
    const artifactId = c.req.param("artifactId");
    if (!ArtifactId.safeParse(artifactId).success) return c.notFound();
    c.header("Cache-Control", "no-store");
    return c.redirect(`/view/${artifactId}`, 301);
  });

  for (const page of AUTH_PAGES) {
    app.get(page, async (c) => {
      const asset = await c.env.ASSETS.fetch(new Request(new URL(page, c.req.url)));
      if (page !== "/login") return trustedPage(asset);
      return withSiteKey(trustedPage(asset, LOGIN_CSP), c.env.TURNSTILE_SITE_KEY);
    });
  }

  // The entry of share links (decision 0008). The token is in the fragment, which never reaches
  // this Worker; the page must never redirect, or the browser would carry the fragment along.
  app.get(SHARE_ENTRY_PATH, async (c) => {
    const page = withSiteKey(
      trustedPage(await c.env.ASSETS.fetch(new Request(new URL(SHARE_PAGE, c.req.url))), SHARE_CSP),
      c.env.TURNSTILE_SITE_KEY,
    );
    page.headers.set("X-Robots-Tag", "noindex");
    return page;
  });

  for (const file of STATIC_FILES) {
    app.get(file, (c) => c.env.ASSETS.fetch(c.req.raw));
  }
  app.get("/assets/*", (c) => c.env.ASSETS.fetch(c.req.raw));

  app.notFound((c) => c.json({ error: { code: "not_found", message: "Not found." } }, 404));

  return { app, authFor };
}

const META_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/**
 * Gives a page the public Turnstile site key in a `<meta>`, so the static bundle needs no
 * build per environment. Without a key the page renders no challenge.
 */
export function withSiteKey(page: Response, siteKey: string | undefined): Response {
  if (!siteKey) return page;
  const content = siteKey.replace(/[&<>"']/g, (char) => META_ESCAPES[char] ?? char);
  return new HTMLRewriter()
    .on("head", {
      element(head) {
        head.append(`<meta name="${TURNSTILE_SITE_KEY_META}" content="${content}">`, {
          html: true,
        });
      },
    })
    .transform(page);
}

/** Headers of every page on the app host: strict CSP, never cached, no referrer. */
function trustedPage(asset: Response, policy = PAGE_CSP): Response {
  const response = new Response(asset.body, asset);
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
