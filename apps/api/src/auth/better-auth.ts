import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { jwt } from "better-auth/plugins/jwt";
import { customSession } from "better-auth/plugins/custom-session";
import { passkey } from "@better-auth/passkey";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import { prisma } from "@oneverse/db";
import { authPrisma } from "./oauth-prisma.js";
import { getEffectiveAuthSettings, type EffectiveAuthSettings } from "./auth-settings.js";
import { oneverseUrl, planiverseUrl, songverseUrl, webOrigins } from "../common/utils/web-apps.js";
import { passkeyRpId, sharedCookieDomain, signInOrigins } from "./auth-domains.js";
import { AGENT_CLIENT_SCOPES, AGENT_SCOPES, OAUTH_SCOPES, apiResource, isAppRedirectUri, isLoopbackRedirectUri, mcpResource } from "./oauth-clients.js";
import { clientHostAllowed, getEffectiveAgentSettings } from "../agents/agent-settings.js";
import { fetchClientMetadata } from "../agents/client-metadata-fetch.js";
import { capabilitiesOf } from "../roles/capabilities.js";
import { CLIENT_ADDRESS_HEADER, authRateLimitStorage } from "./auth-rate-limit.js";
import { markInvitationAccepted, passFromCookies, signupAllowed } from "../invitations/signup-gate.js";
import { takeSignupDraft } from "../organizations/organization-signup.js";
import {
  sendChangeEmailConfirmation,
  sendNewEmailVerification,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./email.js";

// Comma-separated list of emails that should be promoted to global admin
// the moment they sign up — there's no other bootstrap path (no "first
// user" logic), so without this every account is an ordinary user until
// someone hand-edits the database.
const bootstrapAdminEmails = new Set(
  (process.env.BOOTSTRAP_ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
);

// AUTH_URL is this API's own public URL (it's where BetterAuth is
// mounted - see main.ts). WEB_URL is the *browser-facing* app's public
// URL: needed separately because WebAuthn ties a passkey to the origin
// the browser was actually on when registering it (the web app), not to
// wherever the auth server happens to live, and because verification/
// reset-password links redirect back into the web app, which - now that
// it's a different origin from AUTH_URL - has to be explicitly trusted.
// PLANIVERSE_URL, when set, is the second web app's (issue #241): trusted
// the same way, and under the same parent domain (see web-apps.ts).
// ONEVERSE_URL, when set, is where people sign in (issue #303): only it then
// shares BetterAuth's cookie with the API, and Songverse and Planiverse sign
// in through it as OAuth clients, on whatever domain they're on.
const authUrl = new URL(process.env.AUTH_URL ?? "http://localhost:3001");
const webOriginList = webOrigins();
const signInOriginList = signInOrigins({ songverse: songverseUrl(), planiverse: planiverseUrl(), oneverse: oneverseUrl() });
const signInHostnames = signInOriginList.map((origin) => new URL(origin).hostname);
// The OAuth provider's sign-in page: Oneverse's, or Songverse's without it.
const signInPage = `${oneverseUrl() ?? songverseUrl()}/sign-in`;
// Where an outside app (an AI agent, issue #751) is allowed or refused, beside it.
const consentPage = `${oneverseUrl() ?? songverseUrl()}/consent`;

const cookieDomain = sharedCookieDomain(authUrl.hostname, ...signInHostnames);

/**
 * BetterAuth issues sessions (cookie-based, shared with the web app via
 * cross-subdomain cookies - see `advanced.crossSubDomainCookies` below)
 * and JWTs (also for the web app, which forwards them as Bearer tokens
 * when calling this API's other endpoints - see JwtAuthGuard).
 *
 * The Prisma User model keeps Songverse's own column names (displayName,
 * avatarUrl) rather than BetterAuth's defaults (name, image) — `user.fields`
 * maps BetterAuth's expected field names onto ours instead of renaming the
 * domain schema. `isGlobalAdmin`/`locale` are registered as additionalFields
 * with `input: false` so BetterAuth's own update-user endpoint rejects any
 * attempt to set them directly (privilege escalation guard) - they're only
 * ever written via the databaseHooks bootstrap logic below, or via this
 * API's own `/users/me` endpoint (see UsersService). Returning them here
 * means the web app's session/get-session call carries everything it needs
 * in one round trip, without a second call back to `/users/me`.
 */
function buildAuth(settings: EffectiveAuthSettings) {
  return betterAuth({
    baseURL: authUrl.origin,
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: webOriginList,
    database: prismaAdapter(authPrisma, { provider: "postgresql" }),
    advanced: {
      // See sharedCookieDomain above.
      crossSubDomainCookies: cookieDomain ? { enabled: true, domain: cookieDomain } : { enabled: false },
      // The client's address as main.ts works it out (Admin > Security's
      // trusted proxies), for the rate limits below.
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
    },
    emailAndPassword: {
      enabled: true,
      // A session is only created once the address is verified - see
      // sendOnSignUp below and the auth-card "check your email" state.
      requireEmailVerification: true,
      sendResetPassword: async ({ user, url }) => {
        await sendPasswordResetEmail(user.email, url);
      },
    },
    emailVerification: {
      sendVerificationEmail: async ({ user, url }) => {
        // Also the second step of an email change (user.email is then the
        // new address), which only a verified account can reach.
        await (user.emailVerified ? sendNewEmailVerification(user.email, url) : sendVerificationEmail(user.email, url));
      },
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      // Deliberately no sendOnSignIn: resending on every failed sign-in
      // attempt from an unverified account would let anyone burn through the
      // Resend quota just by repeatedly submitting the sign-in form. The UI
      // instead offers an explicit "Resend verification email" action, which
      // hits the rate-limited /send-verification-email endpoint below.
    },
    // Google sign-in is opt-in: the button only appears (see
    // apps/web's auth-card.tsx, fed by GET /auth/public-config) once
    // either this or the GOOGLE_CLIENT_ID/SECRET env vars are set via
    // Admin > Auth. Leaving both unset keeps email+password (and
    // passkeys) as the only sign-in methods.
    socialProviders:
      settings.googleClientId && settings.googleClientSecret
        ? { google: { clientId: settings.googleClientId, clientSecret: settings.googleClientSecret } }
        : undefined,
    // Sign-up with an address that has an account says so (issue #640): BetterAuth's own answer is a
    // new account's, so nobody could probe which emails have one, and the person waited for a
    // verification email that never came. Telling them is the admin's choice; sign-up's rate limit
    // below (5 in 10 minutes) keeps probing slow. Any letter case: older rows may have capitals.
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Apps registering themselves (issue #751): only while Admin > Agents allows it.
        if (ctx.path === "/oauth2/register") {
          const agents = await getEffectiveAgentSettings();
          if (!agents.enabled || !agents.dynamicRegistration) {
            throw APIError.from("FORBIDDEN", { message: "This server doesn't let apps register themselves. Ask its admin, or use an app with a Client ID Metadata Document.", code: "AGENT_REGISTRATION_OFF" });
          }
          return;
        }
        if (ctx.path !== "/sign-up/email") return;
        const email = (ctx.body as { email?: unknown } | undefined)?.email;
        if (typeof email !== "string" || !email.trim()) return;
        const existing = await prisma.user.findFirst({ where: { email: { equals: email.trim(), mode: "insensitive" } }, select: { id: true } });
        if (existing) {
          throw APIError.from("UNPROCESSABLE_ENTITY", { message: "This email already has an account. Sign in with it instead.", code: "ACCOUNT_EXISTS" });
        }
      }),
    },
    // Keeps the low-volume Resend free tier from being exhausted by a script
    // hammering the endpoints that actually send email (or repeatedly
    // re-registering accounts).
    rateLimit: {
      // Counted in Redis: one count for all the API's instances.
      customStorage: authRateLimitStorage,
      customRules: {
        "/request-password-reset": { window: 600, max: 3 },
        "/send-verification-email": { window: 600, max: 3 },
        "/sign-up/email": { window: 600, max: 5 },
        "/change-email": { window: 600, max: 3 },
        // Only read the session the cookie already proves, and are called
        // by the web app's server on every user's behalf - so they'd all
        // share that server's one per-IP bucket, and a few quick page
        // changes by anyone would lock everyone out ("Missing bearer
        // token"). Guessing a session token isn't feasible either way.
        "/get-session": false,
        "/token": false,
        // The same for the OAuth provider's (issue #303): the apps' servers
        // trade codes and refresh tokens here for everyone who signs in or
        // opens a page with an expired token, all from their one address -
        // the provider's 20 a minute per address would sign people out.
        // Codes and refresh tokens are long random strings, not guessable.
        "/oauth2/token": false,
        "/oauth2/revoke": false,
      },
    },
    user: {
      fields: {
        name: "displayName",
        image: "avatarUrl",
      },
      // Approve from the current address first, then verify the new one.
      changeEmail: {
        enabled: true,
        sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
          await sendChangeEmailConfirmation(user.email, newEmail, url);
        },
      },
      additionalFields: {
        isGlobalAdmin: { type: "boolean", input: false, defaultValue: false },
        locale: { type: "string", input: false, defaultValue: "en" },
        // Calendars' first day of the week (issue #235); null from the language.
        weekStartsOn: { type: "number", input: false, required: false },
        // Light or dark in every app (issue #540); null follows each device.
        theme: { type: "string", input: false, required: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Every way of signing in (password, passkey, Google, the
          // auto-sign-in after email verification) creates a session, so
          // this is the one place to turn banned and deleted accounts away.
          // JwtAuthGuard re-checks for tokens issued before a ban.
          before: async (session) => {
            const user = await prisma.user.findUnique({
              where: { id: session.userId },
              select: { bannedAt: true, banReason: true, deletedAt: true },
            });
            if (!user || user.deletedAt) {
              throw APIError.from("FORBIDDEN", { message: "This account no longer exists.", code: "ACCOUNT_DELETED" });
            }
            if (user.bannedAt) {
              throw APIError.from("FORBIDDEN", {
                message: user.banReason
                  ? `Your account has been suspended: ${user.banReason}`
                  : "Your account has been suspended.",
                code: "ACCOUNT_BANNED",
              });
            }
          },
        },
      },
      user: {
        create: {
          // Sign-up by invitation only (issue #198): every way of making an
          // account (email, Google) creates the user here. The bootstrap
          // admins can always sign up, so a fresh server can't lock itself out.
          before: async (user, ctx) => {
            // BetterAuth looks an address up in lower case, and Postgres
            // compares case: an older account stored as "Name@Gmail.com" would
            // get a second one, by Google or by email (issue #640).
            const existing = await prisma.user.findFirst({ where: { email: { equals: user.email, mode: "insensitive" } }, select: { id: true } });
            if (existing) {
              throw APIError.from("UNPROCESSABLE_ENTITY", {
                message: "This email already has an account. Sign in with it instead.",
                code: "ACCOUNT_EXISTS",
              });
            }
            const pass = passFromCookies(cookiesOf(ctx));
            if (await signupAllowed(user.email, pass, (email) => bootstrapAdminEmails.has(email.toLowerCase()))) return;
            // Not FORBIDDEN: BetterAuth answers a 403 here with its generic
            // "check your email" (meant for an existing address), so the
            // person would wait for an email that never comes.
            throw APIError.from("UNPROCESSABLE_ENTITY", {
              message: "Sign-up is by invitation only. Ask an admin of this server, or someone in your team, for an invitation.",
              code: "SIGNUP_INVITE_ONLY",
            });
          },
          // isGlobalAdmin isn't settable through BetterAuth's own create/
          // update input (input: false above) - this writes it directly
          // via Prisma after the row exists, the one legitimate way in.
          after: async (user, ctx) => {
            if (bootstrapAdminEmails.has(user.email.toLowerCase())) {
              await prisma.user.update({ where: { id: user.id }, data: { isGlobalAdmin: true } });
            }
            const pass = passFromCookies(cookiesOf(ctx));
            await markInvitationAccepted(user.email, pass);
            // Signed up asking for an organisation (issue #533): theirs now, and they wait for its approval.
            if (pass?.kind === "request") await takeSignupDraft({ id: user.id, email: user.email, name: user.name }, pass.token);
          },
        },
      },
    },
    plugins: [
      jwt({
        jwt: {
          // Its default, written out: the OAuth provider's access tokens
          // (below) take theirs from here, so JwtAuthGuard checks both alike.
          issuer: authUrl.origin,
          // Base user fields only — guards re-derive isGlobalAdmin and other
          // authorization state from Postgres by `sub` rather than trusting
          // token claims (see JwtAuthGuard).
          definePayload: ({ user }) => ({ email: user.email }),
        },
      }),
      // What their roles allow them (issue #160), with the session: the web
      // app shows what they can use, and the docs what's relevant to them,
      // without asking again. Worked out fresh each time, never stored.
      customSession(async ({ user, session }) => {
        const capabilities = await capabilitiesOf(prisma, user.id);
        return {
          user: {
            ...user,
            isReviewer: capabilities.canReview,
            canSeparateStems: capabilities.canSeparateStems,
            // Audio files (issue #183): a role's, or a global admin's.
            canUploadAudio: capabilities.canUploadAudio || (user as { isGlobalAdmin?: boolean }).isGlobalAdmin === true,
            permissions: capabilities.permissions,
            // Signed up asking for an organisation, not approved yet (issue #533): the apps show where it stands, nothing else.
            awaitingApproval: !!(await prisma.user.findUnique({ where: { id: user.id }, select: { awaitingApprovalSince: true } }))?.awaitingApprovalSince,
          },
          session,
        };
      }),
      passkey({
        // Tied to the web apps' origins, not this API's - see the comment
        // on AUTH_URL above - under the parent domain, so passkeys survive
        // a web app moving between subdomains and work in both apps (see
        // passkeyRpId).
        rpID: passkeyRpId(authUrl.hostname, ...signInHostnames),
        rpName: oneverseUrl() ? "Oneverse" : "Songverse",
        origin: signInOriginList,
      }),
      // Sign in with Oneverse (issue #303): the web apps are OAuth clients
      // (see oauth-clients.ts, written when the API starts). Their access
      // tokens are JWTs for this API (`resource`), signed by the jwt plugin
      // above; refresh tokens keep them signed in for 30 days of absence.
      // AI agents (issue #751) are outside clients of the same provider, for
      // the MCP endpoint only: mcp() is the provider with that resource, and
      // the RFC 9728 metadata MCP clients start from.
      mcp({
        resource: mcpResource(),
        loginPage: signInPage,
        // The apps are the API's own (skipConsent): nobody is asked. Outside apps are.
        consentPage,
        scopes: [...OAUTH_SCOPES, ...AGENT_SCOPES],
        resources: [apiResource()],
        // Each client asks only for what it's linked to: the apps for the API
        // (registerOAuthClients), outside apps for the MCP endpoint (mcp() links
        // them as they register), so an agent's token never works on the API.
        enforcePerClientResources: true,
        // Outside apps: who someone is (no email, #661) and the agents' scopes.
        clientRegistrationDefaultScopes: AGENT_CLIENT_SCOPES,
        // For apps without a metadata document (older MCP clients): Admin >
        // Agents turns it off (the /oauth2/register hook above).
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // An app's server refreshes for every page its people open: two at
        // once mustn't sign them out.
        refreshTokenReuseInterval: 30,
        // The apps' own callbacks may be http: (development, a server at home),
        // and so may an agent's on the person's own computer (Claude Code,
        // Codex and other command-line apps listen on localhost, issue #751).
        allowInsecureRedirectUri: (url) => isAppRedirectUri(url) || isLoopbackRedirectUri(url),
      }),
      // Apps identified by the address of their metadata document (MCP
      // 2026-07-28): nothing to register, on any server. Read as an outside
      // download, only from the hosts Admin > Agents allows.
      cimd({
        fetchClientMetadataResource: fetchClientMetadata,
        metadataProfile: "mcp-2026-07-28",
        isMetadataDocumentUrlAllowed: async (clientIdUrl) => clientHostAllowed(await getEffectiveAgentSettings(), clientIdUrl),
      }),
    ],
  });
}

/** The cookies of the request a hook runs in (none outside a request). */
function cookiesOf(ctx: { headers?: Headers; request?: Request } | null | undefined): string | null {
  return ctx?.headers?.get("cookie") ?? ctx?.request?.headers.get("cookie") ?? null;
}

type Auth = ReturnType<typeof buildAuth>;

let cachedAuth: Auth | undefined;
// The AuthSettings row's updatedAt, as of the build that produced
// cachedAuth - `undefined` means "never built yet", distinct from `null`
// ("built once, from no row at all"). Comparing this on every call is what
// lets an admin's save (which bumps updatedAt via @updatedAt) take effect
// without a restart, in this and every other process, at the cost of one
// cheap indexed lookup per call - see auth-settings.ts's own note on why
// that lookup isn't itself cached.
let cachedUpdatedAtMs: number | null | undefined;

/**
 * Returns the current BetterAuth instance, rebuilding it only when the
 * admin-managed settings (Admin > Auth) have actually changed since the
 * last build.
 */
export async function getAuth(): Promise<Auth> {
  const settings = await getEffectiveAuthSettings();
  const updatedAtMs = settings.updatedAt?.getTime() ?? null;
  if (cachedAuth === undefined || updatedAtMs !== cachedUpdatedAtMs) {
    cachedAuth = buildAuth(settings);
    cachedUpdatedAtMs = updatedAtMs;
  }
  return cachedAuth;
}
