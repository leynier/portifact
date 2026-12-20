// The account endpoints under /api/v1/account (plan section 6, "Cuenta"): the signed-in user's
// browser sessions, connected apps, defaults for new artifacts, data export and deletion. They answer only the dashboard's session cookie from the
// app's own pages. Bearer tokens are refused: account management has no OAuth scope. The CLI
// lists and revokes the same connected apps through ./tokens.ts, with its own narrow scope.
//
// A session of an account that has not accepted the current terms reaches only what lets a
// person leave without accepting them (docs/legal.md, "Leaving without accepting"): each route is
// named in `ACCOUNT_ROUTE_OPERATIONS` and classified by `accountSessionUsableWithoutCurrentTerms`
// (reads, removals, narrowing changes, the export and the deletions); anything else, or a route
// without a name, answers `terms_not_accepted` (fail closed).
import {
  AccountDeletionCodeRequest,
  AccountDeletionCodeSent,
  AccountDeletionInput,
  AccountDeletionResult,
  AccountDeletionWithCodeInput,
  AccountExport,
  AccountSettings,
  AccountSettingsUpdate,
  AccountSuspensionView,
  type AppResource,
  ArtifactId,
  accountExportFileName,
  BRAND_LIMITS,
  BrandSettings,
  BrandUpdate,
  BrowserSessionList,
  CommentNoticeMute,
  CommentNoticeMuteUpdate,
  type ConnectedApp,
  ConnectedAppList,
  DataGrantCode,
  DataGrantCodeRequest,
  DataGrantControl,
  DataGrantList,
  DataGrantRevocation,
  DataGrantStatus,
  DataRightsRequest,
  DataRightsRequested,
  DisconnectResult,
  ERROR_STATUS,
  type ErrorCode,
  type ErrorDetail,
  OwnDataPage,
  OwnDocumentDeletion,
  OwnErasureView,
  SignOutOthersResult,
  WorkspaceParam,
} from "@portifact/contracts";
import { CollectionName, DocumentId, ExportCursor } from "@portifact/contracts/artifact-data";
import { accountSessionUsableWithoutCurrentTerms } from "@portifact/domain";
import {
  accountSuspensionView,
  artifactDataEnabled,
  type ConnectedAppRow,
  customDomainsServing,
  dataGrantControl,
  dataNamespaces,
  deleteAccountWithCode,
  deleteBrand,
  deleteOwnDocument,
  disconnectApp,
  exportAccount,
  exportOwnData,
  getAccountSettings,
  getBrandSettings,
  getCommentNoticeMute,
  issueAccountDeletionCode,
  issueDataGrantCode,
  listBrowserSessions,
  listConnectedApps,
  listDataGrants,
  openDataGrants,
  RecipientSuppressedError,
  readBrandLogo,
  removeBrandLogo,
  requestAccountDeletion,
  requestDataRights,
  requestOwnErasure,
  revokeDataGrants,
  setBrandLogo,
  setCommentNoticeMute,
  updateAccountSettings,
  updateBrand,
} from "@portifact/services";
import type { Context } from "hono";
import { Hono } from "hono";
import { routePath } from "hono/route";
import { authUrls, CLI_CLIENT_ID } from "../auth/config.ts";
import { deliverAccountDeletionCode, type EmailSender, emailLocale } from "../auth/email.ts";
import { checkLimits, deletionCodeAttemptChecks, deletionCodeSendChecks } from "../auth/limits.ts";
import type { Env } from "../env.ts";
import {
  artifactDb,
  artifactRegion,
  artifactStorage,
  bucketOf,
  defaultDb,
  ownerScope,
  regionsOf,
} from "../regions.ts";
import { fromAppOrigin, hasSessionCookie, SESSION_COOKIE } from "./access.ts";
import { readJson } from "./http.ts";
import { accountRouteOperation } from "./terms-operations.ts";

/** The dashboard session behind a request: its user and the session's own ID. */
export interface AccountSession {
  userId: string;
  sessionId: string;
  /** Whether the account accepted the current terms (`needsTermsAcceptance`). */
  termsAccepted: boolean;
}

export type AccountSessionLookup = (request: Request) => Promise<AccountSession | undefined>;

export interface AccountDeps {
  session(env: Env): AccountSessionLookup;
  /**
   * Ends every other session of the request's user through Better Auth, so its session hooks
   * run: they revoke the tokens that apps received through those browser sessions.
   */
  signOutOthers(env: Env): (request: Request) => Promise<void>;
  /** Sends the account deletion code. */
  email(env: Env): EmailSender;
  now(): number;
}

type AccountContext = Context<{ Bindings: Env }>;

export function accountRoutes(deps: AccountDeps) {
  const routes = new Hono<{ Bindings: Env }>();

  routes.use("/api/v1/account/*", async (c, next) => {
    await next();
    c.res.headers.set("Cache-Control", "no-store");
  });

  /**
   * Runs `handler` for the dashboard session of the request, or refuses it. A session of an
   * account without the current terms runs only the operations the domain rule leaves open, by
   * the route's name (`accountRouteOperation`); an unnamed route is refused to it.
   */
  const sessionOnly =
    (handler: (c: AccountContext, session: AccountSession) => Promise<Response>) =>
    async (c: AccountContext) => {
      const request = c.req.raw;
      if (request.headers.has("authorization")) {
        return error(c, "forbidden", "Account settings need a dashboard session.");
      }
      if (!hasSessionCookie(request.headers.get("cookie"))) {
        return error(c, "unauthenticated", "Sign in to see your account.");
      }
      if (!fromAppOrigin(request, authUrls(c.env.APP_ORIGIN).origin)) {
        return error(c, "forbidden", "Cross-origin request refused.");
      }
      const session = await deps.session(c.env)(request);
      if (!session) return error(c, "unauthenticated", "Sign in to see your account.");
      const operation = accountRouteOperation(c.req.method, routePath(c));
      if (!session.termsAccepted && !accountSessionUsableWithoutCurrentTerms(operation)) {
        return error(
          c,
          "terms_not_accepted",
          "Accept the current terms in the dashboard to change your account.",
        );
      }
      return handler(c, session);
    };

  routes.get(
    "/api/v1/account/sessions",
    sessionOnly(async (c, session) => {
      const rows = await listBrowserSessions(regionsOf(c.env).global, {
        userId: session.userId,
        currentSessionId: session.sessionId,
        now: deps.now(),
      });
      return c.json(
        BrowserSessionList.parse({
          items: rows.map((row) => ({
            current: row.current,
            userAgent: row.userAgent,
            createdAt: iso(row.createdAt),
            lastActiveAt: iso(row.lastActiveAt),
            expiresAt: iso(row.expiresAt),
            signInMethod: row.signInMethod,
          })),
        }),
      );
    }),
  );

  routes.post(
    "/api/v1/account/sessions/sign-out-others",
    sessionOnly(async (c, session) => {
      const others = (
        await listBrowserSessions(regionsOf(c.env).global, {
          userId: session.userId,
          currentSessionId: session.sessionId,
          now: deps.now(),
        })
      ).filter((row) => !row.current).length;
      await deps.signOutOthers(c.env)(c.req.raw);
      return c.json(SignOutOthersResult.parse({ signedOut: others }));
    }),
  );

  routes.get(
    "/api/v1/account/apps",
    sessionOnly(async (c, session) => {
      const rows = await listConnectedApps(regionsOf(c.env).global, {
        userId: session.userId,
        now: deps.now(),
      });
      const present = connectedAppView(c.env.APP_ORIGIN);
      return c.json(ConnectedAppList.parse({ items: rows.map(present) }));
    }),
  );

  routes.delete(
    "/api/v1/account/apps/:clientId",
    sessionOnly(async (c, session) => {
      const result = await disconnectApp(regionsOf(c.env).global, {
        userId: session.userId,
        clientId: c.req.param("clientId") as string,
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(
        DisconnectResult.parse({ clientId: result.value.clientId, disconnected: true }),
      );
    }),
  );

  // Whether the operator suspended this account, with the statement of reasons (operations.md,
  // "Reports"), for the Settings page. Session only, like every account endpoint.
  routes.get(
    "/api/v1/account/suspension",
    sessionOnly(async (c, session) =>
      c.json(
        AccountSuspensionView.parse(await accountSuspensionView(defaultDb(c.env), session.userId)),
      ),
    ),
  );

  // Defaults for new artifacts, applied by the publish service for every client.
  routes.get(
    "/api/v1/account/settings",
    sessionOnly(async (c, session) => {
      const result = await getAccountSettings(regionsOf(c.env).global, { userId: session.userId });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(AccountSettings.parse(result.value));
    }),
  );

  routes.patch(
    "/api/v1/account/settings",
    sessionOnly(async (c, session) => {
      const body = await readJson(c, AccountSettingsUpdate, 1024);
      if (!body.ok) return body.response;
      const result = await updateAccountSettings(regionsOf(c.env).global, {
        userId: session.userId,
        update: body.value,
        now: deps.now(),
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(AccountSettings.parse(result.value));
    }),
  );

  // The caller's comment notices for one artifact: whether the owner's plan has them and the
  // caller's mute. A personal preference, like the settings, so it has no MCP tool or CLI command.
  const muteRoute = "/api/v1/account/comment-notices/:artifactId";
  routes.get(
    muteRoute,
    sessionOnly(async (c, session) => {
      const artifactId = ArtifactId.safeParse(c.req.param("artifactId"));
      if (!artifactId.success) return error(c, "not_found", "Artifact not found.");
      const result = await getCommentNoticeMute(await artifactDb(c.env, artifactId.data), {
        userId: session.userId,
        artifactId: artifactId.data,
        now: deps.now(),
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(CommentNoticeMute.parse(result.value));
    }),
  );

  routes.put(
    muteRoute,
    sessionOnly(async (c, session) => {
      const artifactId = ArtifactId.safeParse(c.req.param("artifactId"));
      if (!artifactId.success) return error(c, "not_found", "Artifact not found.");
      const body = await readJson(c, CommentNoticeMuteUpdate, 256);
      if (!body.ok) return body.response;
      const result = await setCommentNoticeMute(await artifactDb(c.env, artifactId.data), {
        userId: session.userId,
        artifactId: artifactId.data,
        muted: body.value.muted,
        now: deps.now(),
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(CommentNoticeMute.parse(result.value));
    }),
  );

  // The brand of the account's space on the viewer's bar (premium plan P9). Session only, like
  // the other account settings: a leaked token must never be able to dress the bar as someone
  // else, and agents have no use for it (decision 0003 keeps credentials-like powers narrow).
  // `?workspace=<slug>` names a workspace, as on the other owner-scoped routes; without it the
  // personal space. The services decide the role (`brand`, admins only) and the plan (the
  // owner's), and a workspace the user is not in answers like a missing one.
  const brandRoute = "/api/v1/account/branding";
  const brandScope = async (c: AccountContext, session: AccountSession) => {
    const raw = c.req.query("workspace");
    const slug = raw === undefined || raw === "" ? undefined : WorkspaceParam.safeParse(raw);
    if (slug && !slug.success) {
      return { ok: false as const, code: "not_found" as const, message: "Workspace not found." };
    }
    return ownerScope(c.env, session.userId, slug?.data);
  };
  const brandAnswer = (c: AccountContext, result: Awaited<ReturnType<typeof getBrandSettings>>) =>
    result.ok ? c.json(BrandSettings.parse(result.value)) : error(c, result.code, result.message);

  routes.get(
    brandRoute,
    sessionOnly(async (c, session) => {
      const scope = await brandScope(c, session);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db } = scope.value;
      return brandAnswer(c, await getBrandSettings(db, { actor, now: deps.now() }));
    }),
  );

  routes.put(
    brandRoute,
    sessionOnly(async (c, session) => {
      const body = await readJson(c, BrandUpdate, 4096);
      if (!body.ok) return body.response;
      const scope = await brandScope(c, session);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db } = scope.value;
      return brandAnswer(
        c,
        await updateBrand(db, {
          actor,
          update: body.value,
          blockedHosts: [new URL(c.env.APP_ORIGIN).hostname, c.env.CONTENT_DOMAIN],
          now: deps.now(),
        }),
      );
    }),
  );

  routes.delete(
    brandRoute,
    sessionOnly(async (c, session) => {
      const scope = await brandScope(c, session);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db } = scope.value;
      return brandAnswer(c, await deleteBrand(db, { actor, now: deps.now() }));
    }),
  );

  // The logo is sent as the raw bytes of the file; its declared type and name are ignored, and
  // the services judge it by its bytes.
  routes.put(
    `${brandRoute}/logo`,
    sessionOnly(async (c, session) => {
      const bytes = await readBounded(c.req.raw, BRAND_LIMITS.logoMaxBytes);
      if (bytes === null) {
        return error(
          c,
          "invalid_input",
          `logo: Use an image of at most ${BRAND_LIMITS.logoMaxBytes / 1000} KB.`,
        );
      }
      const scope = await brandScope(c, session);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db } = scope.value;
      const bucket = bucketOf(regionsOf(c.env).get(actor.region));
      return brandAnswer(c, await setBrandLogo(db, bucket, { actor, bytes, now: deps.now() }));
    }),
  );

  routes.delete(
    `${brandRoute}/logo`,
    sessionOnly(async (c, session) => {
      const scope = await brandScope(c, session);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db } = scope.value;
      return brandAnswer(c, await removeBrandLogo(db, { actor, now: deps.now() }));
    }),
  );

  // The stored logo for the Branding page's own preview: same-origin and session only, so it is
  // never an address another site can show; served as an image that can never run.
  routes.get(
    `${brandRoute}/logo`,
    sessionOnly(async (c, session) => {
      const scope = await brandScope(c, session);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db } = scope.value;
      const logo = await readBrandLogo(db, bucketOf(regionsOf(c.env).get(actor.region)), {
        actor,
      });
      if (!logo.ok) return error(c, logo.code, logo.message);
      return new Response(logo.value.body, {
        headers: {
          "Content-Type": logo.value.type,
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
          "Cross-Origin-Resource-Policy": "same-origin",
          "Content-Disposition": "inline",
        },
      });
    }),
  );

  // The account's data as a JSON download, offered before deletion (plan section 5).
  routes.get(
    "/api/v1/account/export",
    sessionOnly(async (c, session) => {
      const now = deps.now();
      const result = await exportAccount(defaultDb(c.env), {
        userId: session.userId,
        now,
        // The account's drafts live in the region of each artifact (decision 0027).
        regions: regionsOf(c.env)
          .all()
          .map((handles) => handles.db),
      });
      if (!result.ok) return error(c, result.code, result.message);
      c.header("Content-Disposition", `attachment; filename="${accountExportFileName(now)}"`);
      return c.json(AccountExport.parse(result.value));
    }),
  );

  // Deletes the account: the email typed again and a session signed in within the last minutes.
  routes.post(
    "/api/v1/account/delete",
    sessionOnly(async (c, session) => {
      const body = await readJson(c, AccountDeletionInput, 1024);
      if (!body.ok) return body.response;
      const result = await requestAccountDeletion(regionsOf(c.env), {
        userId: session.userId,
        sessionId: session.sessionId,
        confirmEmail: body.value.confirmEmail,
        now: deps.now(),
      });
      if (!result.ok) return error(c, result.code, result.message);
      // The session row is gone with the user; the browser forgets the cookie too.
      c.header(
        "Set-Cookie",
        `${SESSION_COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax`,
      );
      return c.json(AccountDeletionResult.parse({ deleted: true }));
    }),
  );

  // Leaving without accepting new terms (docs/legal.md, "Leaving without accepting"): the
  // account deletion code, emailed to the account's address for a session of an account without
  // the current terms. It never signs anyone in and records no acceptance; the code is never
  // logged or returned.
  routes.post(
    "/api/v1/account/deletion-code",
    sessionOnly(async (c, session) => {
      const body = await readJson(c, AccountDeletionCodeRequest, 256);
      if (!body.ok) return body.response;
      const now = deps.now();
      const ip = c.req.header("cf-connecting-ip") ?? "unknown";
      const limited = await checkLimits(c.env.DB, deletionCodeSendChecks(session.userId, ip), now);
      if (!limited.ok) return tooMany(c, limited.retryAfterSeconds);
      const global = regionsOf(c.env).global;
      const issued = await issueAccountDeletionCode(global, {
        userId: session.userId,
        sessionId: session.sessionId,
        secret: c.env.BETTER_AUTH_SECRET,
        now,
      });
      if (!issued.ok) return error(c, issued.code, issued.message, issued.detail);
      try {
        await deliverAccountDeletionCode(global, deps.email(c.env), {
          email: issued.value.email,
          code: issued.value.code,
          expiresInMinutes: issued.value.expiresInMinutes,
          now: deps.now,
          locale: emailLocale(c.req.raw.headers),
        });
      } catch (failure) {
        if (failure instanceof RecipientSuppressedError) {
          return error(
            c,
            "forbidden",
            "We cannot send email to your account's address because earlier messages to it bounced or were reported as spam. Write to privacy@portifact.com to delete your account.",
            "email_suppressed",
          );
        }
        return error(c, "capacity_unavailable", "The email could not be sent. Try again later.");
      }
      return c.json(
        AccountDeletionCodeSent.parse({
          sent: true,
          expiresInMinutes: issued.value.expiresInMinutes,
        }),
      );
    }),
  );

  routes.post(
    "/api/v1/account/delete-with-code",
    sessionOnly(async (c, session) => {
      const body = await readJson(c, AccountDeletionWithCodeInput, 256);
      if (!body.ok) return body.response;
      const now = deps.now();
      const ip = c.req.header("cf-connecting-ip") ?? "unknown";
      const limited = await checkLimits(c.env.DB, deletionCodeAttemptChecks(ip), now);
      if (!limited.ok) return tooMany(c, limited.retryAfterSeconds);
      const result = await deleteAccountWithCode(regionsOf(c.env), {
        userId: session.userId,
        sessionId: session.sessionId,
        secret: c.env.BETTER_AUTH_SECRET,
        code: body.value.code,
        now,
      });
      if (!result.ok) return error(c, result.code, result.message);
      // The session row is gone with the user; the browser forgets the cookie too.
      c.header(
        "Set-Cookie",
        `${SESSION_COOKIE}=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax`,
      );
      return c.json(AccountDeletionResult.parse({ deleted: true }));
    }),
  );

  // Grants of artifact data (decision 0026, "The grant"): the consent control the viewer and the
  // grant page draw, the code a person's Allow issues, and "Data you shared". Session only, never a
  // bearer token, MCP tool or CLI command: a grant is a person's consent in their browser. Off,
  // they answer 404 like any unknown route.
  const dataGrantsOn = (c: AccountContext) => artifactDataEnabled(c.env);
  const grantHost = (c: AccountContext, host: string | null | undefined) =>
    host === undefined ||
    host === null ||
    host === `${c.req.param("artifactId")}.${c.env.CONTENT_DOMAIN}`
      ? null
      : host;

  routes.get(
    "/api/v1/account/data-grants",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      // The cursor is `<region>:<artifact>`: pages follow the regions in order, then the IDs.
      const regions = regionsOf(c.env).all();
      const raw = c.req.query("after") ?? "";
      const at = raw.indexOf(":");
      const from = at > 0 ? regions.findIndex((handles) => handles.region === raw.slice(0, at)) : 0;
      if (raw !== "" && (at <= 0 || from < 0)) return error(c, "invalid_input", "Invalid cursor.");
      const now = deps.now();
      for (let index = from; index < regions.length; index++) {
        const handles = regions[index] as (typeof regions)[number];
        const page = await listDataGrants(handles.db, bucketOf(handles), {
          userId: session.userId,
          contentDomain: c.env.CONTENT_DOMAIN,
          now,
          after: index === from && raw !== "" ? raw.slice(at + 1) : null,
        });
        const last = index === regions.length - 1;
        if (page.items.length === 0 && page.next === null && !last) continue;
        const next =
          page.next !== null
            ? `${handles.region}:${page.next}`
            : last
              ? null
              : `${(regions[index + 1] as (typeof regions)[number]).region}:`;
        return c.json(DataGrantList.parse({ items: page.items, next }));
      }
      return c.json(DataGrantList.parse({ items: [], next: null }));
    }),
  );

  routes.get(
    "/api/v1/account/data-grants/:artifactId/control",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const artifactId = ArtifactId.safeParse(c.req.param("artifactId"));
      if (!artifactId.success) return error(c, "not_found", "Artifact not found.");
      const result = await dataGrantControl(await artifactDb(c.env, artifactId.data), {
        artifactId: artifactId.data,
        userId: session.userId,
        requestedHost: grantHost(c, c.req.query("host")),
        contentDomain: c.env.CONTENT_DOMAIN,
        customDomains: customDomainsServing(c.env),
        now: deps.now(),
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(DataGrantControl.parse(result.value));
    }),
  );

  routes.post(
    "/api/v1/account/data-grants",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const body = await readJson(c, DataGrantCodeRequest, 1024);
      if (!body.ok) return body.response;
      const input = body.value;
      const [db, bucket] = await artifactStorage(c.env, input.artifactId);
      const host = input.host === `${input.artifactId}.${c.env.CONTENT_DOMAIN}` ? null : input.host;
      const result = await issueDataGrantCode(db, bucket, {
        artifactId: input.artifactId,
        userId: session.userId,
        authSessionId: session.sessionId,
        nonceHash: input.nonceHash,
        requestedHost: host ?? null,
        contentDomain: c.env.CONTENT_DOMAIN,
        customDomains: customDomainsServing(c.env),
        now: deps.now(),
      });
      if (!result.ok) return error(c, result.code, result.message);
      const redeem = new URL(`https://${result.value.host}/__portifact/data/grant`);
      redeem.searchParams.set("flow", input.flow);
      redeem.searchParams.set("code", result.value.code);
      return c.json(
        DataGrantCode.parse({
          code: result.value.code,
          redeemUrl: redeem.toString(),
          expiresAt: iso(result.value.expiresAt),
        }),
      );
    }),
  );

  routes.get(
    "/api/v1/account/data-grants/:artifactId",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const artifactId = ArtifactId.safeParse(c.req.param("artifactId"));
      if (!artifactId.success) return error(c, "not_found", "Artifact not found.");
      const open = await openDataGrants(await artifactDb(c.env, artifactId.data), {
        userId: session.userId,
        artifactId: artifactId.data,
        now: deps.now(),
      });
      return c.json(DataGrantStatus.parse({ artifactId: artifactId.data, openGrants: open }));
    }),
  );

  routes.delete(
    "/api/v1/account/data-grants/:artifactId",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const artifactId = ArtifactId.safeParse(c.req.param("artifactId"));
      if (!artifactId.success) return error(c, "not_found", "Artifact not found.");
      const result = await revokeDataGrants(await artifactDb(c.env, artifactId.data), {
        userId: session.userId,
        artifactId: artifactId.data,
        now: deps.now(),
      });
      return c.json(DataGrantRevocation.parse({ artifactId: artifactId.data, ...result }));
    }),
  );

  // A person's own documents in an artifact (decision 0026): exported and deleted as the visitor
  // the author journal names them, without write permission, the current terms or an open grant.
  const ownData = async (c: AccountContext) => {
    const artifactId = ArtifactId.safeParse(c.req.param("artifactId"));
    if (!artifactId.success) return null;
    const handles = await artifactRegion(c.env, artifactId.data);
    return {
      artifactId: artifactId.data,
      db: handles.db,
      region: handles.region,
      deps: { objects: dataNamespaces(c.env, handles.region), bucket: bucketOf(handles) },
    };
  };

  routes.get(
    "/api/v1/account/data-grants/:artifactId/mine",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const target = await ownData(c);
      if (target === null) return error(c, "not_found", "Artifact not found.");
      const raw = c.req.query("after");
      const at = raw?.indexOf(":") ?? -1;
      const after =
        raw === undefined
          ? null
          : ExportCursor.safeParse({ collection: raw.slice(0, at), id: raw.slice(at + 1) });
      if (after !== null && (at <= 0 || !after.success)) {
        return error(c, "invalid_input", "Invalid cursor.");
      }
      const result = await exportOwnData(target.db, target.deps, {
        userId: session.userId,
        artifactId: target.artifactId,
        region: target.region,
        now: deps.now(),
        after: after === null ? null : (after.data ?? null),
      });
      if (!result.ok) return error(c, result.code, result.message);
      const page = result.value as {
        rows: { collection: string; id: string }[];
        next: { collection: string; id: string } | null;
        revision: number;
      };
      return c.json(
        OwnDataPage.parse({
          rows: page.rows,
          next: page.next === null ? null : `${page.next.collection}:${page.next.id}`,
          revision: page.revision,
        }),
      );
    }),
  );

  routes.delete(
    "/api/v1/account/data-grants/:artifactId/documents/:collection/:id",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const target = await ownData(c);
      const collection = CollectionName.safeParse(c.req.param("collection"));
      const id = DocumentId.safeParse(c.req.param("id"));
      if (target === null || !collection.success || !id.success) {
        return error(c, "not_found", "No such document.");
      }
      const key = c.req.header("Idempotency-Key") ?? null;
      const result = await deleteOwnDocument(target.db, target.deps, {
        userId: session.userId,
        artifactId: target.artifactId,
        region: target.region,
        now: deps.now(),
        collection: collection.data,
        id: id.data,
        idempotencyKey: key !== null && key.length <= 128 ? key : null,
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(OwnDocumentDeletion.parse(result.value));
    }),
  );

  // A request to the people who manage an artifact about what the person saved there: emailed to
  // its admins by the jobs Worker, naming the person only by their visitor ID.
  routes.post(
    "/api/v1/account/data-grants/:artifactId/rights-request",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const target = await ownData(c);
      if (target === null) return error(c, "not_found", "Artifact not found.");
      const body = await readJson(c, DataRightsRequest, 256);
      if (!body.ok) return body.response;
      const result = await requestDataRights(target.db, target.deps.bucket, {
        userId: session.userId,
        artifactId: target.artifactId,
        region: target.region,
        now: deps.now(),
        kind: body.value.kind,
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(DataRightsRequested.parse(result.value), 202);
    }),
  );

  // Deleting everything the person saved in an artifact: a job the server runs to the end in
  // bounded steps, so the request survives the page. Answers the erasure's state.
  routes.post(
    "/api/v1/account/data-grants/:artifactId/erasure",
    sessionOnly(async (c, session) => {
      if (!dataGrantsOn(c)) return error(c, "not_found", "Not found.");
      const target = await ownData(c);
      if (target === null) return error(c, "not_found", "Artifact not found.");
      // One key per confirmed action: a retried request answers that erasure, never a new one.
      const requestKey = c.req.header("Idempotency-Key") ?? "";
      if (!/^[A-Za-z0-9._-]{16,128}$/.test(requestKey)) {
        return error(c, "invalid_input", "An Idempotency-Key header is required.");
      }
      const result = await requestOwnErasure(target.db, target.deps.bucket, {
        userId: session.userId,
        artifactId: target.artifactId,
        region: target.region,
        now: deps.now(),
        requestKey,
      });
      if (!result.ok) return error(c, result.code, result.message);
      return c.json(OwnErasureView.parse(result.value), 202);
    }),
  );

  return routes;
}

/**
 * How a connected app is shown, the same for the dashboard (`/api/v1/account/apps`) and the CLI
 * (`/api/v1/tokens`): only Portifact's own resources are named, and no token ever appears.
 */
export function connectedAppView(appOrigin: string): (row: ConnectedAppRow) => ConnectedApp {
  const urls = authUrls(appOrigin);
  const known: Record<string, AppResource> = {
    [urls.apiResource]: "api",
    [urls.mcpResource]: "mcp",
  };
  return (row) => ({
    clientId: row.clientId,
    name: row.name,
    firstParty: row.clientId === CLI_CLIENT_ID,
    resources: row.resources.flatMap((resource) => known[resource] ?? []),
    scopes: row.scopes,
    approvedAt: iso(row.approvedAt),
    lastIssuedAt: iso(row.lastIssuedAt),
    expiresAt: row.expiresAt === null ? null : iso(row.expiresAt),
    signInMethod: row.signInMethod,
  });
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** The request body, or null when it is longer than `max` bytes; never reads past it. */
async function readBounded(request: Request, max: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > max) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

function error(
  c: AccountContext,
  code: ErrorCode,
  message: string,
  detail?: ErrorDetail | undefined,
): Response {
  const body = detail ? { code, message, details: { reason: detail } } : { code, message };
  return c.json({ error: body }, ERROR_STATUS[code] as 400);
}

function tooMany(c: AccountContext, retryAfterSeconds: number): Response {
  c.header("Retry-After", String(retryAfterSeconds));
  return error(c, "rate_limited", "Too many requests. Wait a moment and try again.");
}
