# Plan 03: Passkey sign-in

**Release:** 0.1.0
**Phase:** 1
**Depends on:** Plan 01
**Covers:** R-003, R-100, R-107, R-108, R-109, R-303, R-410, R-417, R-426
**Reads:** spec/users.md, spec/data.md, spec/functions/access.md, spec/interfaces.md, spec/quality.md
**Goal:** On the Sign in screen, `Sign in with passkey` signs the owner in with any registered passkey and opens Businesses.

## Shared names
- **Uses:** `getEnv()`, `db`, `passkeys`, `createSession(now?: Date): { token: string; cookie: string }` — from Plan 01
- **Uses:** `Button`, `Banner`, `Mono` from `web/src/components/ui.tsx` and the placeholder `web/src/screens/SignIn.tsx` behind the `/sign-in` route — from Plan 01
- **Uses:** passkeys registered as discoverable credentials (`residentKey: "required"`) — from Plan 02, which runs in the same wave. Test against rows inserted directly.

## Tasks

### Task 1: Sign-in endpoints (R-100, R-107, R-108, R-109, R-003, R-410, R-417, R-426)
Sign-in runs without a session, so its endpoints live under `/auth/`. Add to `src/server.ts`:
- `POST /auth/signin/options`: authentication options from `@simplewebauthn/server` with the host of `PUBLIC_URL` as the relying party id, `userVerification: "required"` and an empty `allowCredentials`, so any discoverable passkey on the device can answer with no username. Keep the challenge in memory for 5 minutes, under a random id the response returns.
- `POST /auth/signin/verify` with `{"challenge_id", "response"}`: find the passkey by its credential id, verify the assertion with `PUBLIC_URL` as the expected origin, update its `signCount`, then call `createSession()` and answer with its `Set-Cookie`.

Both endpoints refuse a request whose `Origin` does not match `PUBLIC_URL`, with HTTP 403 `{"error":"invalid origin"}`. When the credential is unknown, the challenge is unknown or expired, or verification fails, answer HTTP 401 `{"error":"sign-in failed"}` and create no session. There are no usernames, emails or passwords, and no screen lists or removes passkeys.

**Exact values:**
- R-107: "verify the browser's WebAuthn assertion against all registered passkeys using the host of `PUBLIC_URL` as the relying party and requiring user verification"
- R-108: "update the passkey's `sign count`, create a session (R-012) with a random 32-character base62 token stored only as its SHA-256 `token hash` and `expires at` set to `created at` plus 30 days, and send the token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie"
- R-109: "create no session and keep the browser signed out."

**Tests:**
- R-108: a verified assertion (WebAuthn verify mocked) stores the new sign count and answers with an `iherald_session` cookie carrying `HttpOnly`, `Secure` and `SameSite=Lax`
- R-109: an assertion with an unknown credential id, or one that fails verification, answers 401 and creates no session row

**Done when:** the tests pass.

### Task 2: Sign in screen (R-303)
Replace the content of `web/src/screens/SignIn.tsx`. `Sign in with passkey` calls options, then `startAuthentication` from `@simplewebauthn/browser`, then verify, and opens `/` on success. A cancel, a rejection or a network failure keeps the screen and shows the failure text. Use `transcript/ui-draft.html` as the visual reference, recoloured to R-300.

**Exact values:**
- R-303 shows: "wordmark with `#C99A1E` shield and `iHerald`, copy `Sign in to manage your businesses and agent keys.`, primary button `Sign in with passkey`, and hint `No passkey on this device? Run bun run passkey-link on the server and open the link it prints.` (`bun run passkey-link` in IBM Plex Mono)."
- R-303 failure: "`Sign-in failed or was cancelled. Try again.`"

**Tests:** none — screen wiring, shown by running

**Done when:** the screen shows every text above, and cancelling the device prompt shows the failure text. Plan 02 runs in the same wave, so a real passkey cannot be registered here yet. The full sign-in in a browser is checked in the Phase 1 review, after both plans have merged.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- In the running app, open `/sign-in` and click `Sign in with passkey`, then cancel the device prompt: you see "Sign-in failed or was cancelled. Try again."
- Phase 1 review, after Plans 02 and 03 have merged: register a passkey with `bun run passkey-link`, clear cookies, open `/sign-in`, sign in, and `/` opens.
