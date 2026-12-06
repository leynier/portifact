import { cimd } from "@better-auth/cimd";
import { oauthDeviceAuthorization, oauthProvider } from "@better-auth/oauth-provider";
import { OTP_LIMITS } from "@portifact/contracts";
import { createDb, regionsFromEnv, schema } from "@portifact/db";
import { logEvent } from "@portifact/domain";
import { claimDirectoryMemberships } from "@portifact/services";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { emailOTP } from "better-auth/plugins";
import type { Env } from "../env.ts";
import { scimEnabled } from "../scim.ts";
import {
  ALL_SCOPES,
  AUTH_BASE_PATH,
  type AuthUrls,
  authUrls,
  REGISTRATION_SCOPES,
} from "./config.ts";
import type { AuthDeps } from "./deps.ts";
import { deliverSignInCode, emailLocale } from "./email.ts";
import { humanHooks } from "./human.ts";
import { inProcessIntrospection } from "./introspection.ts";
import { sessionSignInMethod } from "./sign-in-method.ts";
import { workspaceSso } from "./sso.ts";
import { termsHooks, termsVersionClaim } from "./terms.ts";

/** Session cookies are `__Host-pf.<name>`: Secure, Path=/, no Domain (docs/security.md). */
export const COOKIE_PREFIX = "__Host-pf";

/** Error code when a provider account would be created with an unverified email. */
export const EMAIL_NOT_VERIFIED = "email_not_verified";

/**
 * Claims the directory's pending memberships for an account at sign-in. A failure never stops
 * the sign-in: the next one claims them.
 */
async function claimDirectory(env: Env, userId: string): Promise<void> {
  try {
    await claimDirectoryMemberships(regionsFromEnv(env).global, { userId, now: Date.now() });
  } catch {
    logEvent("log", "scim_claim_failed");
  }
}

export function createAuth(env: Env, deps: AuthDeps) {
  const urls = authUrls(env.APP_ORIGIN);
  const terms = termsHooks(env.DB, env.BETTER_AUTH_SECRET);
  const human = humanHooks(env.DB, env.BETTER_AUTH_SECRET);
  const provider = oauthProvider({
    loginPage: "/login",
    consentPage: "/consent",
    scopes: [...ALL_SCOPES],
    // Metadata advertises only what a client can register for, so an MCP client that asks for
    // every advertised scope never asks for `credentials:manage`, which only the CLI holds.
    advertisedMetadata: { scopes_supported: [...REGISTRATION_SCOPES] },
    resources: [
      { identifier: urls.apiResource, name: "Portifact API" },
      { identifier: urls.mcpResource, name: "Portifact MCP" },
    ],
    // Opaque access tokens are stored in D1, so revocation is immediate and every request is
    // checked against the current grant, session and client state.
    disableJwtPlugin: true,
    grantTypes: ["authorization_code", "refresh_token"],
    accessTokenExpiresIn: 3600,
    // Dynamic client registration stays on for MCP clients that do not use Client ID
    // Metadata Documents. Unauthenticated registration only creates public clients.
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    // What a dynamically registered or CIMD client may request: Better Auth stores the union of
    // these two lists on every such client, whatever `scope` it registered with, and refuses
    // any other scope at authorization. The defaults must be set and stay inside the allowed
    // list, or they would default to every scope, `credentials:manage` included. The person
    // chooses on the consent page which of them the client gets (decision 0001, addendum).
    clientRegistrationDefaultScopes: [...REGISTRATION_SCOPES],
    clientRegistrationAllowedScopes: [...REGISTRATION_SCOPES],
    clientRegistrationRequirePKCE: true,
    // MCP clients that omit application_type but use loopback callbacks register as native
    // clients; web clients keep the https-only redirect policy.
    clientRegistrationDefaultApplicationType: "infer",
    // A client may only request resources it is linked to (RFC 8707). Every new client is
    // linked to the MCP resource; the CLI client is linked to the API by migration 0003.
    clientRegistrationDefaultResources: [urls.mcpResource],
    // The terms version the token's account accepted, from the user row the provider already
    // reads to validate an opaque token, so the API and MCP gates refuse an account on an older
    // version without a read of their own (docs/legal.md, "API and MCP clients").
    customAccessTokenClaims: ({ user }) => termsVersionClaim(user),
  });

  return betterAuth({
    appName: "Portifact",
    baseURL: urls.origin,
    basePath: AUTH_BASE_PATH,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(createDb(env.DB), {
      provider: "sqlite",
      schema: schema.authSchema,
      usePlural: true,
    }),
    trustedOrigins: [urls.origin],
    telemetry: { enabled: false },
    // Sends are limited per email, IP, globally per day and per month, and never go to a
    // suppressed address, in D1 by the auth routes. Better Auth's
    // own limiter keeps counters in isolate memory, which Workers do not share.
    rateLimit: { enabled: false },
    advanced: {
      // The prefix comes from cookiePrefix instead, so names are __Host-pf.<name>.
      useSecureCookies: false,
      cookiePrefix: COOKIE_PREFIX,
      defaultCookieAttributes: { secure: true, httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    session: {
      expiresIn: 7 * 24 * 3600,
      updateAge: 24 * 3600,
      // How the session signed in (decision 0021, "SSO required"): set only by the session hook
      // below, in the statement that creates the row; never input, never changed after.
      additionalFields: {
        signInMethod: { type: "string", required: false, input: false },
      },
    },
    account: {
      // A Google or GitHub sign-in joins the existing account with the same email, but only
      // when the provider vouches for the email and the account's own email is verified. Every
      // Portifact account has a verified email (codes prove it, and providers that do not vouch
      // for it cannot create one), so control of the address is proven on both sides.
      accountLinking: {
        enabled: true,
        disableImplicitLinking: false,
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
      },
      updateAccountOnSignIn: false,
    },
    user: {
      // The terms version the account accepted, with the 18+ confirmation, and when. Only the
      // hooks in terms.ts write them; get-session returns them to the login page.
      additionalFields: {
        termsVersion: { type: "string", required: false, input: false },
        termsAcceptedAt: { type: "date", required: false, input: false },
      },
      // A provider that does not vouch for the email cannot create an account with it, so a
      // later email code for that address never lands in someone else's account.
      validateUserInfo: ({ user, source }) => {
        if (source.action !== "sign-in" && user.emailVerified !== true) {
          return { error: EMAIL_NOT_VERIFIED };
        }
      },
    },
    databaseHooks: {
      // No account is created and no session is issued without the current terms accepted, and
      // no account is created without a solved human check (human.ts). The terms come first, so
      // a refusal for them does not spend the check.
      user: {
        create: {
          before: async (user, ctx) => {
            const accepted = await terms.user.create.before(user, ctx);
            await human.requireForNewUser(ctx);
            return accepted;
          },
        },
      },
      session: {
        create: {
          before: async (session, ctx) => {
            await terms.session.create.before(session, ctx);
            return { data: { ...session, signInMethod: sessionSignInMethod(ctx) } };
          },
          after: async (session, ctx) => {
            await terms.session.create.after(session, ctx);
            human.clear(ctx);
            // A directory's pending membership becomes a membership at the person's first
            // sign-in, now that the terms hook let the session through (decision 0017).
            if (scimEnabled(env)) await claimDirectory(env, session.userId);
          },
        },
      },
      account: {
        create: {
          // Portifact never calls Google or GitHub APIs for the user, so their tokens are not
          // kept.
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null },
          }),
        },
      },
    },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
      },
      github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
    },
    onAPIError: { errorURL: `${urls.origin}/login` },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: OTP_LIMITS.codeTtlSeconds,
        allowedAttempts: OTP_LIMITS.allowedAttempts,
        storeOTP: "hashed",
        sendVerificationOTP: async ({ email, otp }, context) => {
          await deliverSignInCode(regionsFromEnv(env).global, deps.email, {
            email,
            code: otp,
            now: Date.now,
            locale: emailLocale(context?.request?.headers ?? context?.headers),
          });
        },
      }),
      provider,
      oauthDeviceAuthorization({
        verificationUri: `${urls.origin}/device`,
        expiresIn: "10m",
        interval: "5s",
      }),
      cimd({
        fetchClientMetadataResource: deps.fetchClientMetadata,
        metadataProfile: "mcp-2026-07-28",
      }),
      inProcessIntrospection(provider.options),
      // Single sign-on for workspaces (decision 0016); its endpoints are reachable only with
      // SSO_ENABLED (routes.ts).
      workspaceSso({ env, fetch: (input, init) => deps.ssoFetch(input, init), now: Date.now }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type { AuthUrls };
