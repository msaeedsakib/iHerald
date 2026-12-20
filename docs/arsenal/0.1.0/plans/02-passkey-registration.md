# Plan 02: Passkey registration

**Release:** 0.1.0
**Phase:** 1
**Depends on:** Plan 01
**Covers:** R-041, R-045, R-101, R-102, R-103, R-104, R-105, R-106, R-304, R-330, R-331, R-360, R-410, R-411, R-426
**Reads:** spec/data.md, spec/lifecycles.md, spec/events.md, spec/functions/access.md, spec/interfaces.md, spec/quality.md
**Goal:** `bun run passkey-link` prints a one-time link; opening it registers a passkey, signs that browser in and opens the dashboard. A used, expired or unknown link shows the expired/used state.

## Shared names
- **Uses:** `getCliEnv()`, `getEnv()`, `db`, `passkeys`, `passkeyLinks`, `randomBase62`, `sha256Hex`, `createSession(now?: Date): { token: string; cookie: string }` — from Plan 01
- **Uses:** `Button`, `Banner`, `Mono` from `web/src/components/ui.tsx` and the placeholder `web/src/screens/RegisterPasskey.tsx` behind the `/passkey/:token` route — from Plan 01
- **Provides:** passkeys stored with `credentialId`, `publicKey`, `signCount`, `transports` as `@simplewebauthn/server` returns them, registered as discoverable credentials (`residentKey: "required"`). Plan 03 signs in against them with no username.

## Tasks

### Task 1: `bun run passkey-link` (R-101, R-330, R-331, R-411)
`src/cli/passkey-link.ts` calls `getCliEnv()` first and only then loads `src/db/client.ts` with a dynamic `import()`, so a missing variable reaches its own error handling rather than failing at import time. It creates a passkey link with a random 32-character base62 token, stores only its SHA-256 hash with `createdAt` and `expiresAt` = `createdAt` + 15 minutes, and prints two lines to stdout. If `getCliEnv()` throws, print the error naming the missing variable to stderr, create no link and exit with a non-zero status.

**Exact values:**
- R-330 stdout:
  ```
  {{passkey_url}}
  Expires in 15 minutes (works once).
  ```
  where `passkey_url` is "`https://<subdomain>/passkey/<token>` where `<token>` is the 32-character base62 passkey link token", built from `PUBLIC_URL`.
- R-101 example: "a passkey link created at 2026-12-20 19:42 UTC has `expires at` set to 2026-12-20 19:57 UTC."
- R-331: "if `PUBLIC_URL` or the state directory is missing, prints an error naming the missing environment variable to stderr, creates no passkey link and exits with a non-zero status."

**Tests:**
- R-101: a link created at 2026-12-20 19:42 UTC is stored with `expiresAt` 2026-12-20 19:57 UTC and only the SHA-256 hash of the printed token
- R-331: with `PUBLIC_URL` unset, the command writes an error naming `PUBLIC_URL` to stderr, exits non-zero and stores no link

**Done when:** running the command twice prints two different working links.

### Task 2: Registration endpoints (R-102, R-103, R-104, R-105, R-106, R-041, R-045, R-360, R-410, R-426)
Registration runs before the owner has a session, so its endpoints live under `/auth/`, not `/api/` (Plan 04 guards `/api/*` with a session). Add to `src/server.ts`:
- `GET /auth/register/:token`: answers `{"valid": true}` or `{"valid": false}`.
- `POST /auth/register/options` with `{"token"}`: registration options from `@simplewebauthn/server`.
- `POST /auth/register/verify` with `{"token", "response"}`: verifies, saves, signs in.

A link is valid only while it is known, `usedAt` is empty and the current time is before `expiresAt`. An invalid link makes options and verify answer HTTP 410 `{"error":"link expired"}`, which the screen shows as the expired/used state. Options use the host of `PUBLIC_URL` as the relying party id, `PUBLIC_URL` as the expected origin, `userVerification: "required"`, `residentKey: "required"`, one fixed owner user, and every saved passkey as `excludeCredentials`. Keep the challenge in memory for 5 minutes, keyed by the link's token hash. Both auth endpoints also refuse a request whose `Origin` does not match `PUBLIC_URL`, with HTTP 403 `{"error":"invalid origin"}`.

On successful verification, in one transaction: set `usedAt` only where it is still empty (a race that finds it already set counts as used), save the passkey, then call `createSession()` and answer with its `Set-Cookie`. On failed verification, save nothing, leave `usedAt` empty and set no cookie. Every passkey stays valid, and running the command again adds more.

**Exact values:**
- R-102: "start WebAuthn passkey registration with the host of `PUBLIC_URL` as the relying party and user verification required"
- R-103: "save the passkey (R-010), set `used at` on the passkey link so it cannot be reused, and sign that browser in by creating a session as in R-108"
- R-104: "If a browser opens a passkey link that is unknown, already has `used at` set, or is past `expires at`, or clicks `Register passkey` after the link has expired or been used, then the system shall refuse registration"
- R-106: "save no passkey, leave `used at` empty on the passkey link, and create no session."

**Tests:**
- R-104: a link is refused when unknown, when `usedAt` is set, and at exactly its `expiresAt`, and accepted one second before `expiresAt`
- R-103: a verified registration saves the passkey, sets `usedAt` and answers with an `iherald_session` cookie
- R-106: a failed verification (WebAuthn verify mocked to fail) saves no passkey, leaves `usedAt` empty and sets no cookie

**Done when:** the tests pass with `@simplewebauthn/server` verification mocked.

### Task 3: Register passkey screen (R-304, R-041)
Replace the content of `web/src/screens/RegisterPasskey.tsx`. On open, call `GET /auth/register/:token` and show either the prompt or the expired/used state. `Register passkey` calls options, then `startRegistration` from `@simplewebauthn/browser`, then verify, then opens `/`. A 410 at any step switches to the expired/used state. Any other failure, or a cancel, stays on the screen and shows the error. Use `transcript/ui-draft.html` as the visual reference, recoloured to R-300.

**Exact values:**
- R-304 shows: "wordmark with `#C99A1E` shield and `iHerald`, heading `Register a passkey`, copy `Create a passkey on this device to sign in to iHerald.`, and primary button `Register passkey`"
- R-304 expired/used: "`This link has expired or was already used. Run bun run passkey-link on the server for a new one.` (`bun run passkey-link` in IBM Plex Mono) and a link `Back to sign in`, with no registration button"
- R-304 failure: "`Could not register passkey. Try again.`"
- `Back to sign in` opens `/sign-in`.

**Tests:** none — screen wiring, shown by running

**Done when:** a fresh link registers a passkey in a real browser and lands on `/`, and reopening the same link shows the expired/used state.

## Verification
- `bun test` passes, and so do `bun run typecheck` and `bun run build`.
- Run the app locally with `PUBLIC_URL=http://localhost:4000` (WebAuthn allows `localhost`). Run `bun run passkey-link`, open the printed link, click `Register passkey` and complete the device prompt: the dashboard at `/` opens. Open the same link again: you see "This link has expired or was already used. Run bun run passkey-link on the server for a new one." and `Back to sign in`.
