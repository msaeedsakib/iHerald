# Plan 05: Businesses list

**Release:** 0.1.0
**Phase:** 2
**Depends on:** Plan 04
**Covers:** R-007, R-043, R-115, R-116, R-117, R-118, R-119, R-120, R-301, R-306, R-316, R-360, R-400, R-414, R-427
**Reads:** spec/users.md, spec/data.md, spec/lifecycles.md, spec/functions/access.md, spec/interfaces.md, spec/quality.md
**Goal:** The Businesses screen lists the saved businesses in the order added, checks each token live against Meta in parallel (10 seconds at most each), and shows its status with its Pages and linked Instagram accounts. This plan also builds the Graph API client and token encryption that every later Meta plan uses.

## Shared names
- **Uses:** `getEnv()` (for `tokenKey`), `db`, `businesses` — from Plan 01; `withApi`, `api`, `Shell` — from Plan 04; `Button`, `Banner`, `Mono` — from Plan 01
- **Provides:** `graph<T>(token: string, path: string, options: { method?: "GET" | "POST" | "DELETE"; params?: Record<string, string | number | boolean | undefined>; timeoutMs: number }): Promise<T>` and `class GraphError extends Error { kind: "meta" | "unreachable"; code?: number; subcode?: number }` from `src/meta/graph.ts`, plus `TOOL_TIMEOUT_MS = 30_000` and `DASHBOARD_TIMEOUT_MS = 10_000`. For `kind: "meta"`, `message` is Meta's `error.message`, `code` is `error.code` and `subcode` is `error.error_subcode`. Used by plans 07, 08, 09 and 12 to 17.
- **Provides:** `type MetaPage = { id: string; name: string; access_token: string; instagram_business_account?: { id: string; username: string } }` and `fetchAccounts(token: string, timeoutMs: number): Promise<MetaPage[]>` from `src/meta/accounts.ts`. Used by plans 07, 08, 09 and 15.
- **Provides:** `encryptToken(plain: string): string` and `decryptToken(stored: string): string` from `src/lib/token-crypto.ts`. Used by plans 07, 08, 09 and 15.
- **Provides:** `type TokenStatus = { state: "ok"; pages: MetaPage[] } | { state: "rejected"; message: string } | { state: "unreachable" }` and `checkToken(token: string): Promise<TokenStatus>` from `src/businesses/check-token.ts`. Used by plans 07 and 15.
- **Provides:** `Shield` from `web/src/components/Shield.tsx` (props `name`, `colour`). Used by Plan 15.
- **Provides:** the Businesses screen in `web/src/screens/Businesses.tsx`. Plans 07 and 15 add their dialogs to it.
- **Provides:** `GET /api/businesses` in `src/api/businesses.ts`, answering `[{ id, name, token_ending, shield_colour, status }]` where `status` is a `TokenStatus` with each page reduced to `{ id, name, instagram_username }`. Plans 07 and 15 add routes to this file.

## Tasks

### Task 1: Graph API client (R-427, R-360, R-400)
`src/meta/graph.ts` calls `https://graph.facebook.com/v27.0/<path>` with plain `fetch` and sends the token as `access_token`. For GET and DELETE, `access_token` and all parameters go in the query string. For POST, they go in a form body (`application/x-www-form-urlencoded`). An `AbortSignal.timeout(timeoutMs)` bounds every call. A Meta error object becomes `GraphError` with `kind: "meta"`. A network failure, a timeout, or a response that is not JSON becomes `GraphError` with `kind: "unreachable"`. `fetchAccounts` requests `me/accounts` with fields `id,name,access_token,instagram_business_account{id,username}` and follows `paging.next` until every Page has been read, with the same timeout covering the whole read.

**Exact values:**
- R-427: "Calls to Meta's Graph API `v27.0` (`https://graph.facebook.com/v27.0/...`) shall be made with plain `fetch` and no Meta SDK, with a 30-second timeout for MCP tool calls and a 10-second timeout for dashboard token checks."

**Tests:**
- R-360: a Meta error body `{"error":{"message","code","error_subcode"}}` becomes a `GraphError` with `kind: "meta"` and those three values unchanged, and a call that passes its `timeoutMs` (fetch mocked) becomes `kind: "unreachable"`
- R-427: `fetchAccounts` follows `paging.next` and returns the Pages of every page of results

**Done when:** the tests pass with `fetch` mocked.

### Task 2: Token encryption (R-414, R-007)
`src/lib/token-crypto.ts` encrypts with AES-256-GCM using `TOKEN_KEY`, a fresh random 12-byte IV each time, and stores IV, ciphertext and auth tag together as one string. No route ever returns a token, only `token_ending`.

**Exact values:**
- R-414: "Meta system user tokens shall be encrypted at rest in SQLite with AES-256-GCM using the 32-byte base64 `TOKEN_KEY` environment variable (R-021); a saved token is never shown again, with only its last 4 characters displayed on the dashboard."

**Tests:**
- R-414: `decryptToken(encryptToken(t))` returns `t`, two encryptions of the same token differ, and a ciphertext with one changed byte fails to decrypt

**Done when:** the test passes.

### Task 3: Token check and list route (R-115, R-116, R-117, R-118, R-119, R-120, R-043)
`checkToken` calls `fetchAccounts` with `DASHBOARD_TIMEOUT_MS`. It returns `ok` with the Pages, `rejected` with Meta's message on a `kind: "meta"` error, or `unreachable` on a `kind: "unreachable"` error. `GET /api/businesses` (behind `withApi`) loads every business ordered by ascending `createdAt`, decrypts each token, runs every check in parallel, and answers once all have come back, each within 10 seconds. With no businesses it makes no Meta call.

**Exact values:**
- R-117: "check every saved business's token in parallel against Meta Graph API `v27.0` `me/accounts`, allowing at most 10 seconds per business"
- R-115: "in the order they were added (ascending `created at`)"

**Tests:**
- R-117, R-119, R-120: with three businesses whose checks (fetch mocked) accept, reject with a message, and hang past 10 seconds, the route answers in under 11 seconds with `ok` plus Pages, `rejected` plus Meta's message, and `unreachable`, in `createdAt` order, and no answer contains a token

**Done when:** the test passes.

### Task 4: Businesses screen (R-306, R-301, R-316, R-115, R-118, R-119, R-120)
Replace the content of `web/src/screens/Businesses.tsx`, which Plan 04 already renders inside `Shell` at `/`. Do not edit `web/src/App.tsx`. Render the `Add business` button and the row actions `Rename`, `Replace token` and `Remove` now. Plan 07 wires `Add business`, and Plan 15 wires the row actions. Use `transcript/ui-palettes.html` option A as the visual reference, and `transcript/ui-draft.html`, recoloured to R-300, for the empty state.

**Exact values:**
- R-306 shows: "heading `Businesses` and top-right primary button `Add business`; inside a `#FFFFFF` panel, one row per business with its heraldic shield (R-301), business name, live token status, row actions (`Rename`, `Replace token`, and danger `#B3322F` `Remove`) and its Pages list."
- R-306 status: "`#2F7D55` dot + `Token works · ends <last 4>` (last 4 in IBM Plex Mono) when Meta accepts the token; `#B3322F` dot + `Meta rejected the token: <Meta's message>` with no Pages when Meta rejects it (A-20); or `#B3322F` dot + `Could not reach Meta` with no Pages when Meta is unreachable or times out after 10 seconds"
- R-306 Pages: "each Page row shows the Page name followed in `#5B6271` by `Instagram @<username>` when linked or `No Instagram linked` when unlinked; if a working token reaches no Pages, shows `No Pages found for this token`"
- R-306 empty: "`No businesses yet. Add one with a system user token from Meta Business settings, and its Pages and Instagram accounts will appear here.` and primary button `Add business`."
- R-306 failure: "if loading the businesses list from the server fails, shows `Could not load businesses.` with a `Retry` action"
- R-316: "the panel shows static muted (`#5B6271`) text `Checking tokens with Meta…` with no spinner until every check has come back, and then shows every business row at once."
- R-301: "a small heraldic shield carrying the first letter of its name in upper case, coloured automatically using position `(id - 1) mod 5` (counting from 0) of azure `#2A4B9B`, vert `#2F7D55`, purpure `#6B3F8F`, tenné `#A35A1F`, sable `#1C1F26`"; the colour is the stored `shield_colour`, and "the shield is the dashboard's only decorative element."

**Tests:** none — screen rendering, shown by running

**Done when:** with businesses inserted directly into the database (token encrypted), the screen shows "Checking tokens with Meta…" and then every row with its live status and Pages.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- Insert a business row holding a real system user token, encrypted with `encryptToken` (use a one-off script; do not commit the token). Open `/`: the screen shows "Checking tokens with Meta…", then the row with "Token works · ends xxxx" and its Pages with their Instagram accounts. Change one stored token's ciphertext to a token Meta rejects: that row shows "Meta rejected the token: …" and no Pages.
