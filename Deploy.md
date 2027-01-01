# Deploying Oneverse

This documents the working deployment of this repository (Oneverse: the shared API and Worker, Songverse, Oneverse Plan, the docs and the website) to a self-hosted [Dokploy](https://dokploy.com) instance, with a domain for each app (#303): Oneverse's website at `oneverse.top` (#43), where people sign in at `app.oneverse.top`, and the API at `api.oneverse.top`; Songverse at `songverse.top`; Oneverse Plan (the planning on its own, #241) at `planiverse.top` if you deploy it; the docs at `docs.oneverse.top`. Before #303 everything was under `songverse.one` (the app at `app.songverse.one`, the API at `api.songverse.one`). Follow this in order if you're setting it up from scratch, or use it as a reference if something needs fixing later.

## Architecture

Eight things get created in Dokploy, all in one Project, more with the optional apps (Oneverse Plan, the screen app, Oneverse Slides):

| Resource | Type | Built from | Notes |
|---|---|---|---|
| Postgres | Database | Dokploy's built-in template | Shared by the API and the Worker |
| Redis | Database | Dokploy's built-in template | Backs the background jobs' queues (BullMQ), the Worker's heartbeat, and rate limits shared by the API and the Worker |
| API | Application | `Dockerfile.api` | Serves the NestJS API (Oneverse's, for every app), listens on port 3001 |
| Worker | Application | `Dockerfile.api` (same as API) | Same image as API, different start command — runs the background jobs |
| Oneverse | Application | `Dockerfile.oneverse` | Where people sign in, and their account (#303): the apps send them there, listens on port 3000 |
| Songverse | Application | `Dockerfile.songverse` | Songverse's web app (TanStack Start), listens on port 3000 |
| Oneverse Plan | Application | `Dockerfile.planiverse` | Optional (#241): the planning on its own, same accounts and API, listens on port 3000 |
| Screen | Application | `Dockerfile.screen` | Optional (#305): what big screens open, and the operator's console, listens on port 3000 |
| Oneverse Slides | Application | `Dockerfile.slides` | Optional (#646): decks of slides for the screens, listens on port 3000; admins only until opened to everyone |
| Docs | Application | `Dockerfile.docs` | The user documentation, a static site on port 80 |
| Site | Application | `Dockerfile.site` | Oneverse's website at `oneverse.top` (and `songverse.one`), a static page on port 80 |

The API and Worker share one Docker image because they're the same codebase — only the command that starts the container differs.

**What the Worker does** (#92): it runs every background job - bulk songbook uploads, recorded takes turned into Opus with ffmpeg (#127: `Dockerfile.api` installs it; running the Worker elsewhere, install ffmpeg there or takes stay WAV), the hourly clean-up of expired account transfers, and lookups (a new song's artwork, new artists' pictures and bios, the backfills started from Admin > Metadata). The API only adds jobs to the queues; with no Worker running they wait, so songs get no artwork and uploads aren't processed. Admin > Metadata > **Background jobs** shows whether a Worker is running (from a heartbeat it keeps in Redis), each queue's jobs and the last ones' results. For a small setup without a Worker, set `JOBS_IN_API=true` on the API and it runs the jobs itself (it does by default outside production, for `pnpm dev`).

## 1. DNS

Using deSEC.io (or any DNS host with similar record types):

For each domain (`oneverse.top`, `songverse.top`, `songverse.one`, and `planiverse.top` while old links point there):

- **A record**, subname `@` (apex/root) → your server's IP
- **A record**, subname `*` (wildcard) → your server's IP

That covers each domain and every subdomain (`api.oneverse.top`, `docs.oneverse.top`, etc.) with two records per domain.

Verify it resolves before touching Dokploy — cert issuance fails silently if DNS hasn't propagated:
```
dig +short oneverse.top
dig +short api.oneverse.top
dig +short songverse.top
dig +short planiverse.top
dig +short songverse.one
```
Each should print your server's IP.

## 2. Dokploy setup

Create a **Project** to hold everything, then add these five resources.

### Postgres

**Database** → **Postgres**. Set a name and password, and the image `postgres:19`: Oneverse needs PostgreSQL 19 or newer ([ADR 0018](docs/adr/0018-postgres-19-or-newer.md)), and the API doesn't start on an older one. Deploy it, and copy the connection string it gives you — that's your `DATABASE_URL` for the next three steps.

### Redis

**Database** → **Redis**. Copy its connection string too — that's `REDIS_URL`.

### API app

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.api`
- Build context / base directory: `.` (repo root) — see [Gotcha #1](#1-docker-build-context) if this matters to you
- Port: `3001`
- Domain: `api.oneverse.top`
- Watch paths (if you use auto-deploy): `apps/api/**`, `packages/core/**`, `packages/db/**`, `packages/secret-crypto/**`, `packages/tsconfig/**`, `Dockerfile.api`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` - see [Watch paths](#watch-paths)

Environment variables:
```
DATABASE_URL=<Postgres connection string>
REDIS_URL=<Redis connection string>
PORT=3001

# BetterAuth lives here now (apps/api/src/auth/) - see below.
AUTH_URL=https://api.oneverse.top
WEB_URL=https://songverse.top
# Where people sign in (#303) - see below.
ONEVERSE_URL=https://app.oneverse.top
# Only with Oneverse Plan deployed (#241): trusted like WEB_URL - see below.
PLANIVERSE_URL=https://plan.oneverse.top
# Only with the screen app deployed (#305): trusted like WEB_URL - see below.
SCREEN_URL=https://screen.oneverse.top
# Only with Oneverse Slides deployed (#646): trusted like WEB_URL - see below.
SLIDES_URL=https://slides.oneverse.top
BETTER_AUTH_SECRET=<generate one — see below>
BOOTSTRAP_ADMIN_EMAILS=<comma-separated emails to auto-promote on sign-up>

SETTINGS_ENCRYPTION_KEY=<any long random string>

# Transactional email (verification + password reset) — fallback only,
# prefer Admin > Auth once the app is up. See below.
RESEND_API_KEY=<Resend API key>
EMAIL_FROM=Songverse <onboarding@resend.dev>
# …or any SMTP server instead (issue #38):
# EMAIL_PROVIDER=smtp
# SMTP_HOST=smtp.example.com
# SMTP_PORT=587
# SMTP_SECURE=false
# SMTP_USER=<user>
# SMTP_PASSWORD=<password>

# Google sign-in — optional, also configurable via Admin > Auth. See below.
GOOGLE_CLIENT_ID=<Google OAuth client ID>
GOOGLE_CLIENT_SECRET=<Google OAuth client secret>
```

**`AUTH_URL` vs `WEB_URL` vs `API_URL`, since it's easy to mix up:** `AUTH_URL` is this **API's own address** (BetterAuth is mounted here — see `apps/api/src/auth/`). `WEB_URL` is **Songverse's** address — needed here because it's an OAuth client the API registers, at `WEB_URL/auth/callback`, and because notifications link to it. `ONEVERSE_URL` is where people sign in (below). `API_URL` (set on the web apps only, below) is this same API's address again, from the web app's point of view, for its ordinary (non-auth) data calls.

**`ONEVERSE_URL`** (#303, `docs/sign-in-with-oneverse.md`) is the Oneverse app's address (see "Oneverse app" below): people sign in, sign up and manage their account (email, password, passkeys) there, and Songverse and Oneverse Plan are OAuth clients of this API that send them there and keep sessions of their own. The API registers them as clients when it starts, with `WEB_URL` and `PLANIVERSE_URL` as their addresses (`<address>/auth/callback`), so both must be the apps' exact public addresses. Only Oneverse and the API then share a cookie, so `ONEVERSE_URL` must share a parent domain with `AUTH_URL` (`oneverse.top` and `api.oneverse.top`), and the apps may be on any domain (`songverse.top`, `plan.oneverse.top`). Unset, people sign in on Songverse's own page, which no longer exists once the apps are this version: set it.

**`SCREEN_URL`** (#305) is the screen app's address, when it's deployed (see "Screen app" below): big screens call the API from it, and its console (`/operate`) signs in through Oneverse as the OAuth client `screen`, registered when the API starts. Unset, there's no screen app: screens open Songverse's own `/screen`. Phones playing a quiz (#700) join there too, at `/j/<code>`, without an account: the address and QR code a Quiz slide shows. Without it, quizzes can still be shown, but not played with phones.

**`SLIDES_URL`** (#646) is Oneverse Slides' address, when it's deployed (see "Oneverse Slides app" below): where decks of slides are made, signed in through Oneverse as the OAuth client `slides`, registered when the API starts. Songverse's sets link their decks there. Unset, decks can't be made, and the apps' switcher doesn't offer it.

**`PEXELS_API_KEY`** and **`PIXABAY_API_KEY`** (#648) are the free picture providers' API keys Oneverse Slides searches (both free: pexels.com/api, pixabay.com/api/docs). Optional, and better set in Admin > Free pictures, which wins over them; without either, that provider isn't searched. The API then reaches `api.pexels.com`, `pixabay.com`, `images.pexels.com` and `cdn.pixabay.com`.

**`FEATURES_FOR_EVERYONE`** opens features that aren't ready for everyone yet (`FEATURES` in `packages/core/src/features/`): a comma-separated list, such as `slides`, or `all`. Unset, each is for global admins only. Admin > Features sets the same per feature, and a choice saved there wins. Today they're `slides` (Oneverse Slides), `quizzes` (quizzes and polls in Oneverse Slides) `setExport` (printing a set, as a PDF or ChordPro files) `gridView` (bars and beats: the bars row, the Grid view and the Editor's bars), `sheetMusic` (the Sheet music view of songs with a MusicXML file) and `backingBand` (the backing band in Practice). A new feature joins that list, for admins, until it's ready.

**`PLANIVERSE_URL`** (#241) is Oneverse Plan's address, when it's deployed (see "Oneverse Plan app" below): the API trusts it as it trusts `WEB_URL` - for its sign-ins and CORS - and sends notifications about planning-only groups and organisations' events there (their emails link to it; their pushes go to the devices turned on in Oneverse Plan). Unset, there's no Oneverse Plan and everything goes to Songverse. Admin > Organisations shows it.

**Generating `BETTER_AUTH_SECRET`:**
```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```
Keep this stable once set — BetterAuth encrypts its signing key with it in the database, so changing the secret without clearing the `Jwks` table breaks login for everyone until you do.

**`RESEND_API_KEY` / `EMAIL_FROM`:** email addresses now have to be verified before sign-in works (`emailAndPassword.requireEmailVerification` in `apps/api/src/auth/better-auth.ts`), and "forgot password" sends a reset link — both go out through [Resend](https://resend.com). Sign up for a free account, verify a sending domain (or use their shared `onboarding@resend.dev` sender for testing), and create an API key. The env vars here are a fallback: once the app is up, sign in as a global admin and set this at **Admin > Auth** instead — it takes effect immediately, no redeploy needed. **Or any SMTP server** (issue #38): your mail host's, or a sending service's (Amazon SES, Postmark, Mailgun, Brevo…), at **Admin > Auth** or with `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT` (default 587, or 465 with `SMTP_SECURE=true` - TLS from the start; otherwise STARTTLS when offered), `SMTP_USER` and `SMTP_PASSWORD`; set them on the Worker too, which sends notification emails. Without `EMAIL_PROVIDER`, Resend is used when it has a key, else SMTP when it has a host. **Send a test email** at Admin > Auth checks it. Whichever path is used, if the provider has nothing to send with, emails are logged to the container's stdout instead of sent — fine for local dev, **not fine in production** (nobody can verify their account). The app only ever sends account emails (verification, password reset, and the two-step email change from the account page), never bulk/marketing mail, specifically to stay inside the free tier's daily/monthly send cap — don't add new call sites to `apps/api/src/auth/email.ts` without keeping that in mind.

**`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`:** optional, and also settable at **Admin > Auth** instead of these env vars. Leave both unset everywhere to keep email+password (and passkeys) as the only sign-in methods — the "Continue with Google" button only renders once either path is configured. To enable it, create an OAuth 2.0 Client ID at the [Google Cloud Console](https://console.cloud.google.com/apis/credentials) with an authorized redirect URI of `<AUTH_URL>/api/auth/callback/google` (e.g. `https://api.oneverse.top/api/auth/callback/google`).

**Passkeys** (`@better-auth/passkey`) need no extra configuration. They're added and used at Oneverse; their relying-party ID is the parent domain `AUTH_URL` and `ONEVERSE_URL` share (`oneverse.top`, see `apps/api/src/auth/auth-domains.ts`), not Oneverse's own hostname. A passkey works only for the ID it was made for, so the passkeys made before #303 are removed by its migration, and everyone adds theirs again at Oneverse. Moving Oneverse and the API to another domain later does the same: remove them (`DELETE FROM "Passkey"`), as they no longer work.

**The session cookie is cross-subdomain by design** (`advanced.crossSubDomainCookies` in `better-auth.ts`): Oneverse (`app.oneverse.top`) and this API (`api.oneverse.top`) are different origins but the same *site* (same registrable domain), so a cookie scoped to `oneverse.top` reaches both. That parent domain is derived automatically from `AUTH_URL` and `ONEVERSE_URL` (their shared suffix; `WEB_URL` and `PLANIVERSE_URL` instead, without Oneverse), so they must be subdomains of one domain you own — the API refuses to start otherwise. The apps don't use it: each keeps its tokens in a cookie of its own (`oneverse_session_songverse`, `…_planiverse`), on its own domain. Two subdomains of a shared hosting domain (e.g. two different `*.up.railway.app` hosts) won't work either: browsers refuse cookies scoped to a public suffix. This is also why the API's CORS config (`main.ts`) names the web app's exact origin with `credentials: true` rather than using a wildcard — browsers refuse to combine a wildcard `Access-Control-Allow-Origin` with credentialed (cookie-bearing) requests.

**Rate limits and the API docs** (issue #113) are set at **Admin > Security**; these optional env vars are the fallback: `RATE_LIMIT_ENABLED` (default `true` in production), `RATE_LIMIT_PER_MINUTE` (per signed-in user, default 600), `RATE_LIMIT_ANONYMOUS_PER_MINUTE` (per address before sign-in, default 120), `RATE_LIMIT_HEAVY_PER_MINUTE` (uploads, lookups and joins by link, default 30), `RATE_LIMIT_QUIZ_JOINS_PER_MINUTE` (phones joining a quiz, per address, default 600: a room shares one address), `TRUSTED_PROXIES` (proxies in front of the API whose `X-Forwarded-For` is trusted; default 1 in production - Traefik; set 2 with a CDN such as Cloudflare in front of Traefik. Sign-in's own limits - BetterAuth's, 3 sign-ins in 10 seconds per address - count by the same address) `API_DOCS_PUBLIC` (default `false` in production: `/api/docs` for global admins only) and `CONTENT_SECURITY_POLICY` (`enforce`, `report-only` or `off`, default `enforce`: the web app's Content-Security-Policy, issue #114 - the web server asks the API for it every 15 seconds, and reports what it refuses to its own log as `CSP: …`). The counts live in Redis, so they hold across the API's instances.

**AI agents** (issue #751): people connect Claude, ChatGPT, Codex and other AI apps to their account through the API's MCP endpoint, `AUTH_URL/mcp`; the app signs in through Oneverse's `/consent` page and gets a token for `/mcp` only. It's set at **Admin > Agents**; these optional env vars are the fallback, on the API: `AGENTS_ENABLED` (default `true`), `AGENT_CLIENT_HOSTS` (comma-separated hosts whose apps may connect, like `claude.ai,chatgpt.com`; empty for any) and `AGENT_DYNAMIC_REGISTRATION` (default `true`; always off while `AGENT_CLIENT_HOSTS` lists some). The API fetches an app's metadata document from the address the app gives, with the same checks as other outside addresses (https, no private hosts).

**Error reporting** (issue #469) is set at **Admin > Error reporting**; these optional env vars are the fallback, on both the API and the Worker: `ERROR_REPORTING_DSN` (a Sentry or GlitchTip project's DSN; without one nothing is sent), `ERROR_REPORTING_BROWSERS` (default `false`; `true` sends the web apps' errors too, through the API's `POST /error-reports`) and `ERROR_REPORTING_ENVIRONMENT` (default `production`). The API and the Worker post to the DSN's host themselves, so it must be reachable from both.

**Sign-up by invitation only** (issue #198) is switched on at **Admin > Users** (under **Sign-up and invitations**); `SIGNUP_INVITE_ONLY=true` is the fallback (default `false`: anyone can sign up). The `BOOTSTRAP_ADMIN_EMAILS` can always sign up, so a new server can't lock its admins out. With it on and several organisations (`ORGANIZATION_MODE=MULTI`), `SIGNUP_ORGANIZATION_REQUESTS=true` (same place in Admin) also lets anyone sign up by asking for their organisation (issue #533): the account waits for a global admin to approve it under Admin > Organisations. Addresses and phone numbers are checked offline (postal code formats, libphonenumber; no text is sent). `ADDRESS_LOOKUP=true` (Admin > Organisations, default off) also suggests organisations' addresses as they're typed and looks each request's address up for the reviewer: France's from the Base Adresse Nationale through IGN's Géoplateforme (`ADDRESS_LOOKUP_FRANCE`, default on), the rest from OpenStreetMap through Photon (`PHOTON_URL`, default `https://photon.komoot.io`, fair use; self-host it for heavy use). Both are free and keyless; the API calls them, so allow `data.geopf.fr` and your Photon host in its outbound network.

**Notifications by email** (issue #236) are switched on at **Admin > Notifications**; `NOTIFICATION_EMAILS=true` is the fallback (default `false`: notifications only show in the app). They're sent by the Worker, through the same Resend key as account mail, one email per person per batch; the links in them point at `WEB_URL` as the API knows it, since the Worker may run without it.

**Organisations** (issue #241, Oneverse Plan) are set at **Admin > Organisations**; `ORGANIZATION_MODE` is the fallback: `NONE` (the default: Songverse on its own), `SINGLE` (one organisation, everyone who signs in is in it - a church hosting its own server) or `MULTI` (several, each kept apart - a hosted service), and with several, `ORGANIZATIONS_OPEN=true` lets anyone create one (default `false`: global admins only) - and then `ORGANIZATIONS_REVIEWED` (default `true`) has them ask for one, with its city and a contact person, approved by a global admin in Admin > Organisations (issue #364). `ORGANIZATIONS_OWN_STORAGE=true` (or the setting there) lets an organisation's admins with a role that allows it keep its teams' songs' files in the organisation's own bucket - Cloudflare R2, Amazon S3, Backblaze B2 or Wasabi (issue #206): the Worker moves them in and out, checking each file's hash, and they're left out of this server's backups and quotas. Keep `OWN_STORAGE_LOCAL_DIR` unset in production: it turns those buckets into local folders, for the e2e suites.

**Push notifications** (web push, issue #236) are set up at **Admin > Notifications** (**Generate keys**); `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (generate a pair with `npx web-push generate-vapid-keys`) and `VAPID_SUBJECT` (`mailto:` or `https:`, default the web app's https address) are the fallback. The Worker posts to the browsers' push services (fcm.googleapis.com, push.services.mozilla.com, push.apple.com, notify.windows.com) over HTTPS, so it needs outbound access to them; no other address is accepted for a device. `PUSH_TEST_ORIGINS` lets the end-to-end suites use a stand-in push service - never set it in production.

**Songverse Sonic** (issues #63 and #1091) is set up at **Admin > Songverse Sonic**: stem separation with its analysis, and sheet music from PDFs, each turned on by itself and given to people and teams through its own role, **Stem separation** or **Sheet music from PDFs** (**Admin > Roles**, issue #160); these optional env vars are the fallback: `DEMUCS_API_URL` and `DEMUCS_API_KEY` (the Demucs API and its `X-API-Key`; without both, it isn't offered), `DEMUCS_FAST_MODEL` (default `htdemucs`), `DEMUCS_HQ_ENABLED` (default `true`: a finer pass later replaces the quick stems), `DEMUCS_HQ_MODEL` (default `htdemucs_ft`), `STEM_SEPARATION_MONTHLY_LIMIT` (per person in 30 days, default none), `STEM_SEPARATION_ENABLED` and `SHEET_CONVERSION_ENABLED` (what the server is used for, default `true` for both) and `DEMUCS_CALLBACK_SECRET` (signs the server's webhooks; generated and kept in the database when not set). The Worker sends recordings and brings stems in; the Demucs server calls `${AUTH_URL}/stem-separation/callback` when they're ready, so it must be able to reach the API - if it can't, the Worker checks every 2 minutes. The instance's own server is optional: teams and organisations can connect their own Songverse Sonic servers (issue #300) when **Admin > Stem separation** allows it, or `STEM_SEPARATION_OWN_SERVERS=true`; their addresses must be public and https:// unless `STEM_SEPARATION_OWN_SERVERS_PRIVATE=true` (or the Admin switch) allows private and local ones. Their keys are kept encrypted, so `SETTINGS_ENCRYPTION_KEY` must be set. Their webhooks come to `${AUTH_URL}/stem-separation/callback/<server>`.

**Object storage (R2) has two setup paths** — pick one:

1. **Preferred: Admin > Storage** (in the web app, once it's up). Enter the
   account ID, access key ID, secret access key, and bucket there; it's
   saved in the database (secret access key encrypted with
   `SETTINGS_ENCRYPTION_KEY`) and takes effect immediately, no redeploy or
   env var needed. This requires `SETTINGS_ENCRYPTION_KEY` to be set on
   **both** the API and Worker apps (same value on both — it's what
   decrypts the stored secret), generated with:
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```
2. **Fallback: env vars**, only used when nothing has been saved via the
   admin dashboard:
   ```
   R2_ACCOUNT_ID=<Cloudflare account ID>
   R2_ACCESS_KEY_ID=<R2 API token access key ID>
   R2_SECRET_ACCESS_KEY=<R2 API token secret access key>
   R2_BUCKET=songverse
   ```
   `R2_ENDPOINT` is optional — leave it unset and it defaults to
   `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`; only set it if using
   a custom R2 endpoint/domain.

**If neither path is configured**, song attachments (uploaded ChordPro
files, PDF sheet music scans) silently fall back to local disk inside the
container instead of erroring — fine for local dev, **broken in
production**: the API and Worker are separate containers with separate
disks, an upload handled by one won't be visible to the other, and nothing
survives a redeploy either way. Set one of the two paths before anyone
uploads an attachment or runs a bulk content upload for real. Admin >
Storage shows which path is currently active.

**Sync play** (#13) is a WebSocket on the API itself, at
`wss://api.oneverse.top/sync` - the same app and port, nothing to add.
Dokploy's proxy (Traefik) passes WebSocket connections through as they
are; a proxy of your own in front must allow the `Upgrade` header. The
sessions live in Redis, so it works with more than one API instance.

### Worker app

**Application**, same source and Dockerfile as the API:
- Dockerfile path: `Dockerfile.api`
- Build context: `.`
- **No domain, no port** — it doesn't serve web traffic
- **Command override** (usually under an "Advanced" tab, field is typically called "Command"): `node dist/worker.js`
- Watch paths (if you use auto-deploy): the same as the API's - it's the same image, and must be rebuilt whenever the API is

Environment variables - only these three are required:
```
DATABASE_URL=...              # same as the API's
REDIS_URL=...                 # same as the API's
SETTINGS_ENCRYPTION_KEY=...   # same as the API's
```
Everything else the Worker uses - object storage, the metadata providers'
keys (Spotify, Apple Music), MusicBrainz's contact - it reads from what's
saved in the Admin UI, like the API does; `SETTINGS_ENCRYPTION_KEY` is what
decrypts the secrets saved there, so it must be the API's exact value. Only
if you configure those through env vars instead (`R2_*`, `SPOTIFY_*`,
`APPLE_MUSIC_*`, `MUSICBRAINZ_CONTACT`) does the Worker need them too.
Admin > Metadata > **Background jobs** warns when the running Worker has no
`SETTINGS_ENCRYPTION_KEY`, or one that isn't the API's (#95) - its logs then
say "SETTINGS_ENCRYPTION_KEY is not set" or "can't be decrypted". An env var
changed in Dokploy only reaches the container on the next deploy.

It doesn't need `BETTER_AUTH_SECRET`, `AUTH_URL`, `WEB_URL`, the
Resend/Google vars or `PORT`: it serves no HTTP traffic and signs nothing.
(The apps' addresses its notifications link to, it reads from Redis, where the
API keeps them as it starts.)
The Worker also makes the nightly backups (#119): the image has `pg_dump` for
them; see [5. Backups](#5-backups).
Leave `JOBS_IN_API` unset (or `false`) on the API when you run a Worker.

### Oneverse app

Where people sign in, sign up, reset a password and manage their account (#303, `apps/oneverse`), and land on Oneverse's home (#538): their apps, next dates, open places, news, teams and their organisation's links. At `account.oneverse.top` before #538. Songverse and Oneverse Plan send people here and come back signed in; someone already signed in here goes straight through.

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.oneverse`
- Build context: `.`
- Port: `3000`
- Domains: `app.oneverse.top`, and `account.oneverse.top` where it was before #538 (see `REDIRECT_HOSTS`) (it and the API, `api.oneverse.top`, share `oneverse.top`: see `ONEVERSE_URL` above)
- Watch paths (if you use auto-deploy): `apps/oneverse/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/planning/**`, `packages/tsconfig/**`, `Dockerfile.oneverse`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**`

Environment variables:
```
API_URL=https://api.oneverse.top
# The apps it links to (its home page, and where it sends people back to).
SONGVERSE_URL=https://songverse.top
PLANIVERSE_URL=https://plan.oneverse.top   # only with Oneverse Plan
SCREEN_URL=https://screen.oneverse.top     # only with the screen app: the home's Screen tile
SLIDES_URL=https://slides.oneverse.top     # only with Oneverse Slides: where a set's decks are made
# Its own address (the API's ONEVERSE_URL), and its old hosts sent on to it (#538).
ONEVERSE_URL=https://app.oneverse.top
REDIRECT_HOSTS=account.oneverse.top
PORT=3000
```

Then set `ONEVERSE_URL` to its address on the **API** and on each app (below).

### Songverse app

Songverse's web app (`apps/web`). Called the Web app in earlier versions of this guide, built from `Dockerfile.web`.

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.songverse`
- Build context: `.`
- Port: `3000`
- Domain: `songverse.top` (any domain; see "Old links keep working" for `app.songverse.one`)
- Watch paths (if you use auto-deploy): `apps/web/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/planning/**`, `packages/screen/**`, `packages/operator/**`, `packages/tsconfig/**`, `Dockerfile.songverse`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**`

Environment variables:
```
API_URL=https://api.oneverse.top
# Its own address: where Oneverse sends people back to (must match the API's WEB_URL).
WEB_URL=https://songverse.top
# Where people sign in (the API's ONEVERSE_URL).
ONEVERSE_URL=https://app.oneverse.top
# Only with the screen app (#305): its /screen sends screens there, still paired.
SCREEN_URL=https://screen.oneverse.top
# Only with Oneverse Slides (#646): a set's decks are made and opened there.
SLIDES_URL=https://slides.oneverse.top
PORT=3000
```

That's it — the web app no longer talks to Postgres or BetterAuth directly (see the "Where auth lives" note below), so it doesn't need `DATABASE_URL`, `AUTH_URL`, `BETTER_AUTH_SECRET`, `SETTINGS_ENCRYPTION_KEY`, or the Resend/Google vars at all anymore; those all live on the API app now (see above).

**Old links keep working.** Links already sent out (emails, set share links, claim links, bookmarks) point at `app.songverse.one` or `songverse.one`. The website at `songverse.one` sends any path that isn't one of its pages to the same path on the app (see "Site app" below).

Since #303 the app is at `songverse.top`, and links sent before point at `app.songverse.one`: keep that domain on the Songverse app too, and set `REDIRECT_HOSTS=app.songverse.one` on it. A request for a listed host is redirected to the same page on `WEB_URL` (see `packages/app/server/redirect-hosts.mjs`). The website's `APP_URL` (below) sends old `songverse.one` links straight to `songverse.top`.

### Oneverse Plan app

Called Planiverse until #539: its Dockerfile, its package and the `PLANIVERSE_URL` variable keep that name.

Optional (#241): Songverse's planning on its own - My calendar, organisations, their groups and events - for people who plan without playing, signed in to with the same accounts. Deploy it when a server has organisations (Admin > Organisations); without it, people plan in Songverse as before.

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.planiverse`
- Build context: `.`
- Port: `3000`
- Domains: `plan.oneverse.top` (any domain), and `planiverse.top` where it was Planiverse, so old links still work (see `REDIRECT_HOSTS`)
- Watch paths (if you use auto-deploy): `apps/planiverse/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/planning/**`, `packages/tsconfig/**`, `Dockerfile.planiverse`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**`

Environment variables:
```
API_URL=https://api.oneverse.top
# Where a date's set opens (Songverse's sets aren't made in Oneverse Plan). Unset, sets aren't shown.
SONGVERSE_URL=https://songverse.top
# Only with Oneverse Slides: where a deck made from a speaker's file opens. Unset, Plan doesn't offer to make one.
SLIDES_URL=https://slides.oneverse.top
# Its own address (the API's PLANIVERSE_URL), and where people sign in.
PLANIVERSE_URL=https://plan.oneverse.top
ONEVERSE_URL=https://app.oneverse.top
# Its old hosts (comma-separated), sent on to the same page at PLANIVERSE_URL (#539).
REDIRECT_HOSTS=planiverse.top
PORT=3000
```

Then set `PLANIVERSE_URL=https://plan.oneverse.top` on the **API** and redeploy it: until then the API refuses Oneverse Plan's sign-ins. The Worker needs nothing new (the API passes the addresses with each job).

### Screen app

Optional (#305): what big screens open, at `screen.oneverse.top` - a code and a QR code until someone pairs the screen in Songverse, then the set's stage - and the operator's console at `/operate`, signed in through Oneverse. Without it, screens open Songverse's `/screen`, and the console is Songverse's operator view.

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.screen`
- Build context: `.`
- Port: `3000`
- Domain: `screen.oneverse.top` (any domain)
- Watch paths (if you use auto-deploy): `apps/screen/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/screen/**`, `packages/operator/**`, `packages/tsconfig/**`, `Dockerfile.screen`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**`

Environment variables:
```
API_URL=https://api.oneverse.top
# Where a screen is paired (its QR code opens Songverse's Screens page).
SONGVERSE_URL=https://songverse.top
# Its own address (the API's SCREEN_URL), and where operators sign in.
SCREEN_URL=https://screen.oneverse.top
ONEVERSE_URL=https://app.oneverse.top
PORT=3000
```

Then set `SCREEN_URL=https://screen.oneverse.top` on the **API** and redeploy it (until then the API refuses the screen app's calls and its console's sign-ins), and on **Songverse**, whose `/screen` then sends screens already paired there to the screen app, keeping their pairing.

### Oneverse Slides app

Optional (#646): decks of slides for the screens, at `slides.oneverse.top` - made there, or a PowerPoint (.pptx, .ppt), an OpenDocument presentation (.odp) or a PDF turned into slides by the Worker, then put in a set in Songverse like a song. Signed in through Oneverse.

**It's for global admins only until you open it** (Admin > Features > Oneverse Slides > **Everyone**, or `FEATURES_FOR_EVERYONE=slides` on the API): before that, others don't see it in the apps' switcher, Oneverse Slides tells them it's coming, Songverse's sets don't offer **Add a deck**, and the API refuses its decks routes (`FEATURE_OFF`). Decks already in sets still show on the screens. So you can deploy it, try it as an admin, and open it when you're happy.

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.slides`
- Build context: `.`
- Port: `3000`
- Domain: `slides.oneverse.top` (any domain)
- Watch paths (if you use auto-deploy): `apps/slides/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/screen/**`, `packages/tsconfig/**`, `Dockerfile.slides`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**`

Environment variables:
```
API_URL=https://api.oneverse.top
# Its own address (the API's SLIDES_URL), and where people sign in.
SLIDES_URL=https://slides.oneverse.top
ONEVERSE_URL=https://app.oneverse.top
SONGVERSE_URL=https://songverse.top
PORT=3000
```

Then:
1. **DNS:** nothing new when the domain has a wildcard record (step 1); otherwise add `slides` there. Check `dig +short slides.oneverse.top`.
2. **API:** set `SLIDES_URL=https://slides.oneverse.top` and redeploy it, and the **Worker** with it (same image). Until then the API refuses Oneverse Slides' calls and sign-ins. The new migrations add the decks' tables and the features' settings.
3. **Songverse:** set `SLIDES_URL=https://slides.oneverse.top` and redeploy, so its sets link decks there; Oneverse too, so a set's running order links to making one, and Oneverse Plan, so a speaker's file becomes a deck from its date.
4. **Worker:** nothing else to set. It makes the slides: a PDF's pages drawn as pictures, a PowerPoint or an OpenDocument presentation read into editable slides, its pictures converted with sharp (EMF and WMF pictures can't be, and are left out). Imports wait in the `decks` queue (Admin > Metadata > **Background jobs**) while no Worker runs.
5. **Check,** signed in as a global admin: `https://slides.oneverse.top` opens **Decks**; **Import PowerPoint or PDF** with a small .pptx ends with "N slides made from …"; the deck goes in a set with **Add a deck**, and a screen shows it. Signed in as someone else, it says Oneverse Slides is coming.
6. **Open it to everyone** when ready: Admin > Features > Oneverse Slides > **Everyone** > **Save configuration**. Nothing to redeploy.

Decks' pictures and imported files are stored like songs' files (the storage set in Admin > Storage), counted against their owner's or team's storage, and in the backups.

### Site app

Oneverse's website (`apps/site`, #43): one static page in English and French presenting the apps, served by nginx, which sends any other path on to Songverse. It also answers at `songverse.one`, Songverse's address before #303, so old links (`songverse.one/library`, emailed links) still reach the app.

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.site`
- Build context: `.`
- Port: `80`
- Domains: `oneverse.top` and `songverse.one`
- Watch paths (if you use auto-deploy): `apps/site/**`, `Dockerfile.site`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**`

Environment variables: none needed. `APP_URL` (default `https://songverse.top`; `https://app.songverse.one` before #303) is where paths that aren't website pages are redirected. Its links to Oneverse Plan and to the account are built in (`apps/site/src/i18n.ts`).

### Docs app

The user documentation (`apps/docs`), a static site served by nginx.

**Application**, configured as:
- Source: this repo, branch `main`
- Build type: **Dockerfile**
- Dockerfile path: `Dockerfile.docs`
- Build context: `.`
- Port: `80`
- Domain: `docs.oneverse.top` (it was `docs.songverse.one` before #303: keep that domain on the app too, so old links still open)
- Watch paths (under the app's advanced settings, if you use auto-deploy): `apps/docs/**`, `Dockerfile.docs`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**`, so only docs changes rebuild it.

No environment variables. The build fails if any page links to a page or heading that doesn't exist, so a broken docs change never deploys.

### Other parts, deployed on their own

- **Songverse Sonic** (stem separation and music analysis) is its own server, with its own repository and images: [Vulcio/songverse-sonic](https://github.com/Vulcio/songverse-sonic). Point the API at it in **Admin > Stem separation**; teams and organisations can bring their own (#300).
- **The on-site player** (a mini PC driving the screens over HDMI, #247) is [Vulcio/oneverse-pulse](https://github.com/Vulcio/oneverse-pulse). It's a prototype: nothing in this deployment depends on it yet.

### Signing in at Oneverse

A one-time change for a deployment that predates #303, where people signed in on Songverse's own pages. Once the apps are this version they have no sign-in page of their own, so do it with the same deploy, at a quiet time:
This also moves everything from `songverse.one` to the apps' own domains.
1. **Oneverse app:** create it (see "Oneverse app" above) at `account.oneverse.top`, and deploy it.
2. **API:** add the domain `api.oneverse.top` (keep `api.songverse.one` for now: the Sonic servers and anything else calling the old address keep working), and set `AUTH_URL=https://api.oneverse.top`, `ONEVERSE_URL=https://account.oneverse.top`, `WEB_URL=https://songverse.top`, `PLANIVERSE_URL=https://planiverse.top`. Redeploy it and the Worker. The new migrations add the OAuth tables and remove the old passkeys; the API registers Songverse and Planiverse as its clients as it starts.
3. **Songverse:** add `songverse.top` (keep `app.songverse.one`, with `REDIRECT_HOSTS=app.songverse.one`), set `API_URL=https://api.oneverse.top`, `WEB_URL=https://songverse.top`, `ONEVERSE_URL=https://account.oneverse.top`, and redeploy.
4. **Planiverse**, if deployed: domain `planiverse.top`, `API_URL`, `PLANIVERSE_URL=https://planiverse.top`, `ONEVERSE_URL`, `SONGVERSE_URL=https://songverse.top`, and redeploy.
5. **Site:** add the domain `oneverse.top` (keep `songverse.one`), set `APP_URL=https://songverse.top`, and redeploy. **Docs:** add the domain `docs.oneverse.top`, keeping `docs.songverse.one`.
6. **Google sign-in**, if set up: add `https://api.oneverse.top/api/auth/callback/google` to the OAuth client's authorized redirect URIs in the Google Cloud Console.
7. **Stem separation:** the Sonic server's webhooks go to `AUTH_URL`, so it must be able to reach `api.oneverse.top`.
8. **Check** [Verify](#4-verify). Everyone signs in once more (the apps' sessions are new) and adds their passkeys again at Oneverse.

The apps can move to other domains later: change their address on the API and on the app, together. Moving Oneverse and the API changes the passkeys' relying party: remove them again (`DELETE FROM "Passkey"`).

### Oneverse's home at app.oneverse.top

A one-time change for a deployment whose Oneverse app was at `account.oneverse.top` (#538). Same app, now people's home too:
1. **Oneverse app:** add the domain `app.oneverse.top`, keep `account.oneverse.top`; set `ONEVERSE_URL=https://app.oneverse.top`, `REDIRECT_HOSTS=account.oneverse.top` and, with the screen app, `SCREEN_URL`; redeploy.
2. **API**, the **Worker**, **Songverse**, **Oneverse Plan** and the **screen app:** set `ONEVERSE_URL=https://app.oneverse.top` and redeploy them. The cookie's domain and the passkeys' relying party stay `oneverse.top`: everyone stays signed in and keeps their passkeys.
3. **Site:** rebuild it with `PUBLIC_ONEVERSE_URL=https://app.oneverse.top`, or leave it: its link to `account.oneverse.top` is sent on.
4. **Check:** `https://account.oneverse.top/sign-in` answers 301 to `https://app.oneverse.top/sign-in`; signing in to Songverse goes through `app.oneverse.top` and back; signing in at `app.oneverse.top` itself lands on the home.

### Planiverse becomes Oneverse Plan

A one-time change for a deployment that had Planiverse at `planiverse.top` (#539). Same app, same image, new name and address:
1. **Oneverse Plan** (the Planiverse application): add the domain `plan.oneverse.top` and keep `planiverse.top`; set `PLANIVERSE_URL=https://plan.oneverse.top` and `REDIRECT_HOSTS=planiverse.top`, and redeploy.
2. **API:** set `PLANIVERSE_URL=https://plan.oneverse.top` and redeploy it and the Worker. As it starts, the API gives Plan's sign-in client its new address; until then, signing in to Plan is refused.
3. **Oneverse app:** set `PLANIVERSE_URL=https://plan.oneverse.top` and redeploy (the account page's link).
4. **Check:** `https://planiverse.top/calendar` answers 301 to `https://plan.oneverse.top/calendar`, and signing in to Plan comes back there. People who installed Planiverse on a phone's home screen are sent on too; they can add Plan again at its new address.

## 3. Database migrations (automatic)

Nothing to run by hand. The API container applies any pending migrations each time it starts, before serving traffic (see the `CMD` in `Dockerfile.api`), so the first deploy creates the schema and later deploys pick up new migrations. Check the API's startup logs for Prisma's output: either the migrations it applied or `No pending migrations to apply.` If a migration fails, the API won't start and the error will be in those same logs.

The Worker doesn't migrate: its command override (`node dist/worker.js`) replaces the image's start command.

To run migrations manually anyway (e.g. to retry after fixing a failure), open a shell in the running **API** container and run:
```
/repo/packages/db/node_modules/.bin/prisma migrate deploy --config /repo/packages/db/prisma.config.ts
```
Don't use `pnpm --filter @oneverse/db exec ...` there: the image doesn't include the pnpm workspace files, so pnpm finds no matching project and silently does nothing.

## 4. Verify

- `https://api.oneverse.top/health` → `{"status":"ok","version":"0.9.0","commit":"…","migration":"…"}`: the version running (#164) and the database's latest migration
- `https://api.oneverse.top/api/docs` → interactive API documentation
- `https://oneverse.top` → the website, in English (`/fr/` in French); `https://songverse.one` too
- `https://songverse.top` → Oneverse's sign-in page, at `https://app.oneverse.top/sign-in` (and `https://songverse.one/library` redirects to the app)
- `https://docs.oneverse.top` → the documentation, with a language menu (English, Français)
- Sign up for an account → back in Songverse, on `/library`; Oneverse Plan, if deployed, then signs you in without asking
- Sign out in Songverse → back at Oneverse's sign-in page
- On a set, **Sync** → **Turn sync on** → it says who's leading (or that no one is) rather than "Connecting…": the WebSocket gets through

If all of those work, the deployment is healthy end to end: DNS → HTTPS → Songverse → Oneverse → Auth → API → Database.

## 5. Backups

Nothing is safe until it's backed up somewhere else (#119). The Worker does it
every night, on its own, once it's told where:

| What | How |
|---|---|
| **The database** - accounts, songs and their history, sets, every setting saved in Admin | `pg_dump` (custom format, compressed), encrypted with `SETTINGS_ENCRYPTION_KEY`, uploaded as `db/<time>.dump.enc`. Kept: 7 daily, 4 weekly, 12 monthly. |
| **The stored files** - attachments, audio and stems, pictures, themes' and brands' files | Copied to `files/<hash>`. A file's key is the hash of its bytes, so each is copied once. A file deleted from the main storage stays 30 days, then goes. |
| Redis | Not backed up: queues and sync sessions rebuild on their own. |
| **The keys** - `SETTINGS_ENCRYPTION_KEY`, `BETTER_AUTH_SECRET`, the backup bucket's keys | **Not** in the backup: keep them in your password manager. Without `SETTINGS_ENCRYPTION_KEY` a dump can't be opened, nor the secrets saved in Admin. |

**Where.** A second S3-compatible bucket, on another account or provider than
the main storage (Backblaze B2, Amazon S3, a second Cloudflare account's R2), so
one problem can't take both. Its keys need read, write, list and delete on it.
Set it in **Admin > Backups** (saved in the database, the secret encrypted), or
with environment variables on **both the API and the Worker** (the Worker makes
the backups; the API shows them in Admin and queues **Back up now**):
```
BACKUP_S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com   # or https://s3.<region>.backblazeb2.com…; unset for AWS S3
BACKUP_S3_REGION=auto                 # optional
BACKUP_S3_BUCKET=oneverse-backups
BACKUP_S3_PREFIX=songverse-top        # optional: a folder, for several servers in one bucket
BACKUP_S3_ACCESS_KEY_ID=...
BACKUP_S3_SECRET_ACCESS_KEY=...
# Or, instead of a bucket, a folder on the Worker (a mounted disk or network share):
# BACKUP_DIR=/backups
# Optional, also in Admin > Backups:
# BACKUP_ENABLED=true          # on by default once there's a destination
# BACKUP_HOUR_UTC=3
# BACKUP_KEEP_DAILY=7 BACKUP_KEEP_WEEKLY=4 BACKUP_KEEP_MONTHLY=12
# BACKUP_FILE_RETENTION_DAYS=30
```
Admin's settings win over these. Admin > Backups shows the last runs - when,
how big, what was copied, or why one failed - and has **Back up now**. A run
that fails is retried 12 hours later; one missed while the Worker was down runs
as soon as it's back.

**pg_dump's version.** `Dockerfile.api` installs PostgreSQL's own client 19,
and `pg_dump` refuses a server newer than itself. For a newer Postgres, rebuild
with `--build-arg POSTGRES_CLIENTS="19 20"` (in Dokploy: the app's build
arguments), or the backups fail with "server version mismatch" in Admin >
Backups.

The users' own copies of their songs (an archive each person can download and
import again) are another feature, #351.

### Restoring from a backup

Tried once on 2026-10-31 (#119): a whole server backed up, restored into a new
database and empty storage, an API started on it, someone signed in and opened
a song and its file. The e2e suite `api/backups` does the same on every change.

1. **Create an empty database** (in Dokploy, a new Postgres, or `createdb` in
   the existing one). Never restore over the one in use: if it's damaged, keep
   it until the restore is checked.
2. **Run the restore** from the API's image (a one-off container, or a shell
   in the API app's container), with the backup's address and the old
   `SETTINGS_ENCRYPTION_KEY`:
   ```
   SETTINGS_ENCRYPTION_KEY=<the old one> \
   BACKUP_S3_ENDPOINT=... BACKUP_S3_BUCKET=... BACKUP_S3_PREFIX=... \
   BACKUP_S3_ACCESS_KEY_ID=... BACKUP_S3_SECRET_ACCESS_KEY=... \
   node dist/backups/restore.js --list          # the dumps, and the newest backup's version
   node dist/backups/restore.js --database-url postgresql://…/new_db [--at 2026-10-31]
   ```
   It restores the newest dump (or the newest on or before `--at`, a day or a
   time) with `pg_restore`, refusing a database that has any table, then puts
   back every file that database references and the main storage lacks: into
   the bucket the restored Admin > Storage names (or `R2_*`). `--skip-files` or
   `--skip-database` does one half only.
3. **Point the API and the Worker at the new database** (`DATABASE_URL`), with
   the same `SETTINGS_ENCRYPTION_KEY` and `BETTER_AUTH_SECRET`, and redeploy.
   The API applies any migration newer than the dump as it starts. Sign-in
   sessions made after the dump are gone: people sign in again.

Without Oneverse's code, a dump opens with OpenSSL, then `pg_restore`:
```
openssl enc -d -aes-256-cbc -pbkdf2 -iter 100000 -md sha256 -pass env:SETTINGS_ENCRYPTION_KEY -in 2026-10-31T03-00-12Z.dump.enc -out oneverse.dump
pg_restore --no-owner --no-acl -d postgresql://…/new_db oneverse.dump
```
The files are plain copies, named by the SHA-256 of their bytes.

### Moving to a new Postgres major

Oneverse needs PostgreSQL 19 or newer, the version CI tests. On an older one
the API stops as it starts, before changing anything in the database, and says
so in its logs. **Coming from 16, 17 or 18, move the database before deploying
the version of Oneverse that needs 19.**

A new major can't open an older one's data, so don't change the image on the
existing database: copy it into a new one. Dokploy also picks where a database
keeps its data from the image it's created with.

1. Press **Back up now** in Oneverse's Admin > Backups and wait for it to say
   done: it's the copy to go back to.
2. In Dokploy, create a **new** Postgres database, its image set to
   `postgres:19` in the form, and deploy it. Leave the old one running.
3. Stop the API and the Worker, so nothing is written from here on.
4. Open the new database's terminal (`bash`) and copy the old one into it, with
   both databases' internal connection URLs (without `?schema=public`):
   ```
   OLD='postgresql://…'
   NEW='postgresql://…'
   set -o pipefail
   pg_dump -Fc --no-owner --no-acl -d "$OLD" | pg_restore --no-owner --no-acl --exit-on-error --single-transaction -d "$NEW" && echo COPIED
   for DB in "$OLD" "$NEW"; do psql "$DB" -Atc 'select (select count(*) from "User"), (select count(*) from "SongVersion")'; done
   ```
   Go on only if it says `COPIED` and both lines of numbers are the same.
5. Set `DATABASE_URL` on the API and the Worker to the new database, and deploy
   both. Sign in, open a song and play its audio, then **Back up now** again.
6. Keep the old database until you're sure, then delete it. Before step 5,
   going back is starting the API and the Worker again; after it, what was
   saved since is lost.

## 6. Versions, upgrading and rolling back

Oneverse has one version for the whole product (#164): the API, the Worker,
the web apps and the database's migrations ship together. `/health` and Admin >
Metadata > **Background jobs** say which one runs (a build that isn't a release
says `0.9.0-dev`), with the database's latest migration; Background jobs warns
when the Worker runs another version than the API. Releases start at `0.9.0`;
`1.0` means a solid foundation, not a promise that nothing changes after it -
each release's notes say what changed and what to do. How a release is made:
[docs/releases.md](docs/releases.md).

**Pinning a version.** Each release's images are on GitHub's registry:
`ghcr.io/vulcio/oneverse-api:0.9.0` (and `oneverse-songverse`,
`oneverse-planiverse`, `oneverse-oneverse`, `oneverse-screen`, `oneverse-docs`, and since 1.0 `oneverse-slides`,
`oneverse-site`), also tagged with the minor version (`0.9`, which follows its
fixes) and `latest`. In Dokploy, an app built from a **Docker image** instead
of the repository runs exactly that version: give it the image, keep the same
environment, and for the Worker the same command override. Building from the
repository instead follows `main` (or a tag, set as the branch).

**Upgrading.**
1. Read the release's notes on GitHub, above all "Changes that need attention".
   From 0.9 to 1.0: [docs/upgrading-to-1.0.md](docs/upgrading-to-1.0.md), which
   starts with moving to Postgres 19.
2. **Back up now** in Admin > Backups, and wait for it to say done.
3. Deploy the API and the Worker at the new version, together (the same
   image), then the web apps. The API applies the new migrations as it starts
   ([3](#3-database-migrations-automatic)); if one fails, the API doesn't start
   and the old version keeps the database as it was.
4. Check `/health` says the new version, and Background jobs that the Worker
   does too.

**Rolling back.** Deploy the previous version's images again. Migrations only
go forward, so this works when the newer release changed no tables, or only
added some (its notes say). When it changed them, restore the backup made
before the upgrade into a new database (above) and point the old version at it;
what was done since is lost, so roll back early or fix forward.

## Gotchas already hit (and fixed in the repo)

These were real failures during the first deploy. The fixes are already committed, but they're documented here in case a future change accidentally reintroduces one of them.

#### 1. Docker build context
Every Dockerfile lives at the **repo root** (`Dockerfile.api`, `Dockerfile.songverse`, `Dockerfile.planiverse`…), not inside `apps/api/` or `apps/web/`. They need to reach sibling folders (`packages/*`) during the build, and some platforms — Dokploy included — default the build context to "the directory the Dockerfile is in," ignoring a separately configured context path. Keeping the Dockerfiles at the root sidesteps the ambiguity entirely: wherever the Dockerfile is *is* the context.

#### 2. pnpm version drift
Every Dockerfile pins pnpm in its base stage, with `npm install -g pnpm@12.30.1` (Node no longer comes with corepack since version 25). It must be the version in `package.json`'s `packageManager`: a newer pnpm once broke the "copy `package.json` files first, then install" layer-caching pattern the Dockerfiles use, and since pnpm 11 the lockfile names pnpm's own version, so `--frozen-lockfile` refuses a lockfile another one wrote. To change it: `package.json`, every Dockerfile, then `pnpm install`, all in one commit. A library whose install script nobody has decided on also stops the install: say yes or no to it under `allowBuilds` in `pnpm-workspace.yaml`.

#### 3. Missing OpenSSL
Both Dockerfiles now `apt-get install openssl` in the base stage. `node:26-slim` doesn't include it, and Prisma's query engine needs it to detect which binary variant to use — without it, Prisma falls back to a guess that happens to work on some hosts and might not on others.

#### 4. `vite preview` blocking the production domain
`apps/web/vite.config.ts` sets `preview.allowedHosts: true`. By default, `vite preview` (which is what serves the Songverse app in production here — see the comment at the top of `Dockerfile.songverse` for why) only trusts `localhost`, as a defense meant for a developer's own machine. Behind Dokploy's reverse proxy, that protection is redundant — the proxy already controls which domains reach the container.

#### 5. The API URL must be a runtime value, not baked in at build time
`packages/app/src/public-env.ts` reads `API_URL` from the container's environment at request time, rather than through Vite's `VITE_`-prefixed build-time env inlining. The build-time approach requires the hosting platform to correctly pass a value as a Docker *build argument* specifically (not just a regular env var), which didn't work reliably here. If `/users/me` or similar ever starts failing again with something like `Failed to parse URL from /users/me`, it means `API_URL` isn't set on the Songverse (or Oneverse Plan) app's environment variables.

#### 6. Auth's session cookie and CORS have to agree on the exact origin
Since BetterAuth moved into `apps/api`, its session cookie is set by `api.oneverse.top` but needs to be usable by pages served from Oneverse (`app.oneverse.top`; the web app's, before #303) — a genuinely cross-origin (though same-site) setup. Two things have to be configured together, in `apps/api/src/main.ts` / `auth/better-auth.ts`, or sign-in silently stops persisting:
- CORS must name the web apps' **exact** origins (`ONEVERSE_URL`, `WEB_URL`, `PLANIVERSE_URL`) with `credentials: true` — `cors: true` (reflecting any origin) or a wildcard origin cannot be combined with credentialed requests; the browser will drop the cookie.
- BetterAuth's `advanced.crossSubDomainCookies` must be enabled **with an explicit `domain`** of the shared parent (`oneverse.top`). Enabling it without one doesn't help: BetterAuth then defaults the domain to `AUTH_URL`'s own hostname (`api.oneverse.top`), which the web app still never sees. `better-auth.ts` derives this domain from `AUTH_URL`/`ONEVERSE_URL`, so in practice this means those two env vars must be right.

If sign-in appears to succeed (a 200 comes back) but the user is immediately signed out again on the next page load, check these two first — it's almost always one of them, usually caused by `ONEVERSE_URL`/`AUTH_URL` being wrong or swapped. If instead Oneverse signs you in but the app sends you straight back to it, check the app's own `WEB_URL` (or `PLANIVERSE_URL`): it must be the address the browser uses, the one the API has too.

## Redeploying after a code change

Push to `main`, then trigger a rebuild in Dokploy for whichever app(s) changed (API and Worker share an image, so a backend change means rebuilding both). New Prisma migrations apply automatically when the API restarts (see step 3).

### Watch paths

With auto-deploy on, Dokploy rebuilds an app only when a push changes a file matching its watch paths. They're exactly what each app's Dockerfile copies:

| App | Watch paths |
|---|---|
| API, Worker | `apps/api/**`, `packages/core/**`, `packages/db/**`, `packages/secret-crypto/**`, `packages/tsconfig/**`, `Dockerfile.api`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |
| Oneverse | `apps/oneverse/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/planning/**`, `packages/tsconfig/**`, `Dockerfile.oneverse`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |
| Songverse | `apps/web/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/planning/**`, `packages/screen/**`, `packages/operator/**`, `packages/tsconfig/**`, `Dockerfile.songverse`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |
| Oneverse Plan | `apps/planiverse/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/planning/**`, `packages/tsconfig/**`, `Dockerfile.planiverse`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |
| Screen | `apps/screen/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/screen/**`, `packages/operator/**`, `packages/tsconfig/**`, `Dockerfile.screen`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |
| Oneverse Slides | `apps/slides/**`, `packages/core/**`, `packages/ui/**`, `packages/app/**`, `packages/screen/**`, `packages/tsconfig/**`, `Dockerfile.slides`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |
| Site | `apps/site/**`, `Dockerfile.site`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |
| Docs | `apps/docs/**`, `Dockerfile.docs`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `patches/**` |

The root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` and `patches/**` are in every app's: every image installs its dependencies from them, so a dependency change rebuilds them all.

- `packages/core` (shared types, translations, the API client) is in the API's and every web app's: a change there has to reach them all, or the web apps and the API disagree.
- `packages/ui` and `packages/app` (#241: the UI, signing in) are in every web app's: a change there rebuilds Oneverse, Songverse, Oneverse Plan and the screen app; `packages/planning` (the planning screens) only Songverse and Oneverse Plan; `packages/screen` (what a screen shows, #305) and `packages/operator` (the operator's console and Live's present controls) Songverse and the screen app.
- `packages/db` holds the Prisma schema and migrations: a new migration rebuilds the API, which applies it as it starts (step 3).
- `e2e/`, `docs/` and the `.md` files at the root aren't in any image, so changing them rebuilds nothing.

If a Dockerfile starts copying something new (another package, say), add it to that app's watch paths too, or a change there won't redeploy it.
