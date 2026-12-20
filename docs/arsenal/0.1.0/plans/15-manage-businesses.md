# Plan 15: Manage businesses

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 07, Plan 09
**Covers:** R-018, R-129, R-130, R-131, R-132, R-133, R-134, R-135, R-136, R-137, R-308, R-309, R-310
**Reads:** spec/data.md, spec/functions/access.md, spec/interfaces.md
**Goal:** On the Businesses screen the owner can rename a business, replace its token (checked with Meta) and remove it after confirming. Replacing and removing drop the whole Page cache.

## Shared names
- **Uses:** `db`, `businesses`, `sha256Hex` — from Plan 01; `withApi`, `api` — from Plan 04; `checkToken(token: string): Promise<TokenStatus>`, `encryptToken`, `Shield`, `src/api/businesses.ts`, `web/src/screens/Businesses.tsx` — from Plan 05; `checkBusinessName(name: string, exceptId?: number): "invalid" | "duplicate" | null`, `findBusinessByTokenHash(hash: string): { id: number; name: string } | undefined` — from Plan 07; `dropPageCache(): void` — from Plan 09; `Dialog`, `Button`, `Banner`, `Mono` — from Plan 01

## Tasks

### Task 1: Rename (R-129, R-130, R-308)
`PATCH /api/businesses/:id` with `{"name"}` uses `checkBusinessName(name, id)`. On `invalid`, answer 400 `{"error":"invalid_name"}`. On `duplicate`, answer 400 `{"error":"duplicate_name"}`. Otherwise update only `name`: shield colour, token and `createdAt` stay. The business's own name in a different case is not a duplicate. The Rename dialog prefills the name, and on success closes and reloads Businesses (the shield shows the new initial in its old colour).

**Exact values:**
- R-129: "update `name` and keep `shield colour`, encrypted `token` and `created at` unchanged"
- R-308 shows: "heading `Rename business`, field `Name` prefilled with the current name (1 to 60 characters, unique ignoring case), buttons `Cancel` and primary `Save`"
- R-308 empty: "if `Name` is empty or longer than 60 characters, refuses saving and shows `Enter a name up to 60 characters.` (A-25); if another business already uses that name ignoring case, shows `A business named <name> already exists.`"
- R-308 failure: "keeps the dialog open and shows `Could not save the new name. Try again.`"

**Tests:**
- R-129, R-130: renaming to a new 60-character name keeps `shieldColour`, `tokenCiphertext` and `createdAt`, while an empty name, a 61-character name and another business's name in different case are refused, and the business's own name in different case is accepted

**Done when:** the test passes.

### Task 2: Replace token (R-131, R-132, R-133, R-134, R-309)
`PUT /api/businesses/:id/token` with `{"token"}`:
1. An empty token answers 400 `{"error":"empty_token"}`.
2. If `findBusinessByTokenHash(sha256Hex(token))` finds another business, answer 409 `{"error":"duplicate_token","name":<its name>}`. The business's own current token is allowed.
3. `checkToken(token)`. On `rejected`, answer 422 `{"error":"meta_rejected","message":<Meta's message>}`. On `unreachable`, answer 502 `{"error":"unreachable"}`. The old token stays.
4. Overwrite `tokenCiphertext`, `tokenHash` and `tokenEnding`, then call `dropPageCache()`. A token that reaches no Page is still saved.

The dialog closes and refreshes Businesses on success.

**Exact values:**
- R-132: "overwrite the business's encrypted `token`, `token hash` and `token ending` (last 4 characters), and drop the whole in-memory Page cache for every business (R-181)"
- R-309 shows: "heading `Replace token`, copy `Replace the system user token for <business name> (currently ends <last 4>).` (last 4 in IBM Plex Mono, A-25), field `System user token` (IBM Plex Mono input) with hint `Business settings › Users › System users › Generate token.`, buttons `Cancel` and primary `Check and save`"
- R-309 empty: "if `System user token` is empty, refuses saving and shows `Paste a system user token.`"
- R-309 failures: "if Meta rejects the token, keeps the existing token and shows `Meta rejected this token: <Meta's message>. Generate a new one and paste it again.`; if the token is already saved on another business, keeps the existing token and shows `This token is already saved as <name>` (A-51, A-57); if Meta cannot be reached or the 10-second check times out, keeps the existing token and shows `Could not reach Meta`"

**Tests:**
- R-131, R-132: replacing with the business's own current token is accepted and saved, and a successful replace changes `tokenEnding` and calls `dropPageCache`
- R-134: a token saved on another business is refused with `duplicate_token` and that business's name, with no Meta call and the old token kept
- R-133: when Meta rejects or does not answer (fetch mocked), the old ciphertext, hash and ending stay unchanged

**Done when:** the tests pass with Meta mocked.

### Task 3: Remove (R-135, R-136, R-137, R-018, R-310)
`DELETE /api/businesses/:id` deletes the row (and with it the encrypted token), then calls `dropPageCache()`. Nothing at Meta changes. `Remove` opens the confirmation. `Cancel` closes it with no request, and a confirmed `Remove` deletes the business and returns to Businesses. Tool calls already running keep the token they resolved.

**Exact values:**
- R-136: "delete its row and its encrypted token, drop the whole in-memory Page cache for every business (R-018, R-181), make no change at Meta so its scheduled posts still go out"
- R-310 shows: "heading `Remove <business name>?`, copy `This removes the business and its token from iHerald. Nothing changes at Meta, and scheduled posts still go out.`, buttons `Cancel` and danger `#B3322F` `Remove`"
- R-310 failure: "keeps the dialog open and shows `Could not remove business. Try again.`"

**Tests:**
- R-136: removing a business deletes its row and calls `dropPageCache`, and makes no Meta call

**Done when:** the test passes, and in the browser `Cancel` leaves the business listed.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- In the browser on Businesses: rename "Irixsoft" to "Irixsoft Ltd" and the row keeps its shield colour. Replace its token with the same token: the row still shows "Token works". Paste another business's token: "This token is already saved as …". Remove a business, `Cancel` first (still listed), then `Remove` (gone). Over MCP, `list_accounts` no longer lists it.
