# Plan 04: Sessions, shell and cleanup

**Release:** 0.1.0
**Phase:** 1
**Depends on:** Plan 01
**Covers:** R-002, R-042, R-051, R-110, R-111, R-112, R-113, R-114, R-171, R-174, R-175, R-183, R-305, R-315, R-408, R-412, R-413, R-418
**Reads:** spec/users.md, spec/data.md, spec/lifecycles.md, spec/events.md, spec/functions/access.md, spec/functions/media.md, spec/interfaces.md, spec/quality.md
**Goal:** `/api/*` is guarded by the session cookie and the Origin check. The signed-in pill sidebar shell holds Businesses and Agent keys, and signs out. Any 401 sends the dashboard to Sign in. The hourly cleanup removes ended sessions and used or expired passkey links.

## Shared names
- **Uses:** `getEnv()`, `db`, `sessions`, `passkeyLinks`, `sha256Hex`, `SESSION_COOKIE = "iherald_session"`, `createSession` — from Plan 01
- **Uses:** `Button`, `Banner` from `web/src/components/ui.tsx` and the `/` and `/keys` routes in `web/src/App.tsx` — from Plan 01
- **Provides:** `withApi(handler: (req: Request) => Response | Promise<Response>): (req: Request) => Promise<Response>` from `src/auth/guard.ts`: wraps every `/api/*` route. Used by plans 05, 06, 07 and 15.
- **Provides:** `api<T>(path: string, init?: { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown }): Promise<T>` from `web/src/api.ts`. It sends JSON with `Content-Type: application/json` on every non-GET (empty object body when none), throws `ApiError { status: number; body: unknown }` on a non-2xx answer, and on 401 navigates to `/sign-in` first. Used by plans 05, 06, 07 and 15.
- **Provides:** `Shell` from `web/src/Shell.tsx`. Plan 04 alone edits `web/src/App.tsx` so the `/` and `/keys` routes render `web/src/screens/Businesses.tsx` and `web/src/screens/AgentKeys.tsx` inside `Shell`. Plans 05 and 06 then replace only the content of those screen files.
- **Provides:** `GET /api/session` behind `withApi`, answering `{"signed_in": true}`. `Shell` calls it when it mounts.
- **Provides:** `runCleanup(now?: Date): Promise<void>` and `startCleanup(): void` from `src/cleanup.ts`. Plan 10 adds upload steps to `runCleanup`.

## Tasks

### Task 1: Reading the session and guarding `/api/*` (R-110, R-111, R-113, R-114, R-002, R-042, R-412, R-413)
In `src/auth/guard.ts`, `withApi` reads the `iherald_session` cookie and looks up the SHA-256 hash of its value. The session is live only while the current time is before its `expiresAt`, and use never extends `expiresAt`. Check the session first: without a live session, answer HTTP 401 `{"error":"unauthenticated"}`. Then, for POST, PUT, PATCH and DELETE only, require `Content-Type: application/json` and an `Origin` equal to `PUBLIC_URL`, otherwise answer HTTP 403 `{"error":"invalid origin"}`. GET needs only the session. Also wrap Plan 01's 404 fallback for unmatched `/api/*` paths in `withApi`, so a request without a session gets 401 there too.

**Exact values:**
- R-110: "treat the owner as signed in and shall not extend `expires at` on use"
- R-111: "refuse `/api/*` requests with HTTP 401 and `{"error":"unauthenticated"}`"
- R-113: "accept POST, PUT, PATCH and DELETE requests to `/api/*` only when the browser has a live session, the request is JSON, and its `Origin` header matches `PUBLIC_URL`"
- R-114: "refuse the request with HTTP 403 and `{"error":"invalid origin"}`."

**Tests:**
- R-110, R-111: a session is accepted one second before its `expiresAt` and refused with 401 `{"error":"unauthenticated"}` at exactly `expiresAt`, and an accepted request leaves `expiresAt` unchanged
- R-111: a GET to `/api/*` with no cookie, or with an unknown token, answers 401 `{"error":"unauthenticated"}`
- R-113, R-114: with a live session, a POST with a wrong `Origin`, with no `Origin`, or with a non-JSON content type answers 403 `{"error":"invalid origin"}`, while a GET with no `Origin` passes

**Done when:** the tests pass.

### Task 2: Sign out (R-112, R-042)
Add `POST /api/session/sign-out` behind `withApi`. It deletes only the session that matches this browser's cookie, and clears the cookie (`iherald_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`).

**Exact values:**
- R-112: "delete only that browser's session record and clear its session cookie, leaving sessions on other browsers active"

**Tests:**
- R-112: with two live sessions, signing out with one cookie deletes that session and leaves the other

**Done when:** the test passes.

### Task 3: Shell and 401 handling (R-305, R-315, R-183, R-111, R-418)
`web/src/api.ts` is the dashboard's only path to `/api/*`. Any 401 sends the browser to `/sign-in`. Add `GET /api/session` (behind `withApi`, answering `{"signed_in": true}`), and have `Shell` call it through `api()` when it mounts, so opening `/` or `/keys` while signed out lands on Sign in. `web/src/Shell.tsx` is the pill sidebar: a floating `#1C1F26` pill on the left holding, from top to bottom, the `#C99A1E` logo shield, the `Businesses` icon button (`/`), the `Agent keys` icon button (`/keys`), a spacer and the `Sign out` icon button. The active item has `#2A4B9B` fill and a `#FFFFFF` icon. The screen fills the remaining space on `#EEF0F3`. `Sign out` calls the endpoint from Task 2 and opens `/sign-in`. Lay it out for desktop windows only. Use `transcript/ui-palettes.html` option A as the visual reference.

**Exact values:**
- R-305 failure: "if sign-out fails to reach the server, keeps the current screen and shows `Could not sign out. Try again.`"
- R-315: "when any dashboard request to the server answers HTTP 401, the dashboard goes to the Sign in screen (R-303)."
- R-418: "designed for desktop browser windows with WebAuthn passkey support; on a phone it works but is not laid out for mobile screens."

**Tests:** none — layout and navigation, shown by running

**Done when:** signed in, the sidebar switches between the two placeholder screens and `Sign out` lands on Sign in. Signed out, opening `/keys` lands on Sign in.

### Task 4: Cleanup task (R-051, R-171, R-174, R-175, R-408)
`src/cleanup.ts`: `runCleanup` deletes every passkey link whose `usedAt` is set or whose `expiresAt` has passed, and every session whose `expiresAt` has passed. `startCleanup` runs it once at server start and then every hour in-process. Call `startCleanup()` from `src/server.ts` after the environment check. A failing run is logged and does not stop the server. Plan 10 adds the upload steps.

**Exact values:**
- R-174: "delete every passkey link whose `used at` is set or whose `expires at` has passed (opposite case: unused passkey links whose `expires at` has not passed are kept)."
- R-175: "delete every session whose `expires at` has passed (opposite case: sessions whose `expires at` is in the future are kept)."
- R-408: "run its cleanup pass immediately on startup as well as every hour"

**Tests:**
- R-174, R-175: one run deletes a used link, an expired unused link and an expired session, and keeps an unused unexpired link and a live session

**Done when:** the test passes, and the server log shows the cleanup run at start.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- `curl -i localhost:4000/api/session/sign-out -X POST` answers 401 `{"error":"unauthenticated"}`.
- In the browser, signed in: the pill sidebar shows Businesses active on `/` and Agent keys active on `/keys`, and `Sign out` opens Sign in. After signing out, `/` opens Sign in.
