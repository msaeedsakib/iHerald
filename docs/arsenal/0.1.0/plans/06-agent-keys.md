# Plan 06: Agent keys

**Release:** 0.1.0
**Phase:** 2
**Depends on:** Plan 04
**Covers:** R-044, R-141, R-142, R-143, R-144, R-145, R-146, R-180, R-302, R-311, R-312, R-313, R-314, R-415
**Reads:** spec/data.md, spec/lifecycles.md, spec/functions/access.md, spec/interfaces.md, spec/quality.md
**Goal:** The Agent keys screen shows the MCP address and the active keys in creation order. The owner creates a named key, sees it once with the Claude Code command, and revokes keys after confirming.

## Shared names
- **Uses:** `getEnv()`, `db`, `accessKeys`, `randomBase62`, `sha256Hex` — from Plan 01; `withApi`, `api`, `Shell` — from Plan 04; `Button`, `Dialog`, `Banner`, `Mono` — from Plan 01
- **Provides:** access keys stored as `accessKeys.keyHash = sha256Hex(<full key text including the ihk_ prefix>)`. Plan 08 authenticates `/mcp` by hashing the bearer value the same way.

## Tasks

### Task 1: Key routes (R-141, R-142, R-143, R-145, R-180, R-044, R-415)
In `src/api/keys.ts`, behind `withApi`:
- `GET /api/keys` answers `{ mcp_url: "<PUBLIC_URL>/mcp", keys: [{ id, name, created_at, last_used_at }] }`, ordered by ascending `createdAt`.
- `POST /api/keys` with `{"name"}` refuses a name that is empty or longer than 60 characters with HTTP 400 `{"error":"invalid name"}`. Otherwise it generates `ihk_` followed by 28 random base62 characters, stores only its SHA-256 hash with the name, `createdAt` and an empty `lastUsedAt`, and answers `{ id, name, key }`. This is the only answer that ever carries the key.
- `DELETE /api/keys/:id` deletes the row; there is no disabled state.

**Exact values:**
- R-141: "generate a key formatted as `ihk_` followed by 28 random base62 characters, store only its SHA-256 `key hash` with `name`, `created at` and empty `last used at` (R-014, R-021), and allow two keys to share a `name`"
- R-142: "If the `name` given when creating an access key is empty or longer than 60 characters, then the system shall refuse to create the access key."
- R-143: "return the full key text once to the owner and never show or return it again on any later request"

**Tests:**
- R-141, R-143: a created key matches `^ihk_[0-9A-Za-z]{28}$`, only its SHA-256 hash is stored, and `GET /api/keys` afterwards never contains it
- R-142: names of 60 characters and a second key with the same name are accepted, while an empty name and a 61-character name are refused with no row created

**Done when:** the tests pass.

### Task 2: Date display (R-302)
`web/src/lib/dates.ts`: `formatDay(iso)` shows the date in the browser's time zone as `20 Dec`, adding the year when it is not the current year. `formatLastUsed(iso | null)` shows a relative time (`4 minutes ago`, using `Intl.RelativeTimeFormat("en", { numeric: "auto" })`) or `Never`.

**Exact values:**
- R-302: "dates are shown in the browser's time zone as `20 Dec`, adding the year when it is not the current year; `Last used` is shown as a relative time (`4 minutes ago`) or `Never` when unused."

**Tests:**
- R-302: `formatDay` gives `20 Dec` for a date in the current year and `20 Dec 2025` for one in an earlier year, and `formatLastUsed` gives `4 minutes ago` for four minutes back and `Never` for null

**Done when:** the test passes.

### Task 3: Agent keys screen and dialogs (R-311, R-312, R-313, R-314, R-144, R-146)
Replace the content of `web/src/screens/AgentKeys.tsx`, which Plan 04 already renders inside `Shell` at `/keys`. Do not edit `web/src/App.tsx`. `Create key` opens the Create key dialog. A successful create replaces it with the Key created dialog. `Done` closes it and reloads the list, and the key is not kept in any state afterwards. `Revoke` opens the confirmation. `Cancel` closes it with no request, and a confirmed `Revoke` deletes the key and reloads the list. Use `transcript/ui-draft.html` (new-key dialog), recoloured to R-300, as the visual reference.

**Exact values:**
- R-311 shows: "heading `Agent keys`, top-right primary button `Create key`, lede `Agents use this address with an access key.`, and a `#FFFFFF` panel whose top row displays `https://<subdomain>/mcp` in IBM Plex Mono with a `Copy` button; below it, a table with columns `Key`, `Created`, `Last used` and a trailing action column showing `Revoke` in `#B3322F` on every row." The `Key` column shows the key's name.
- R-311 copy: "briefly showing `Copied`"
- R-311 empty: "keeps the MCP endpoint row with `Copy`, and below it shows `No agent keys yet. Create a key to connect Claude Code, T3 or another MCP client.` with button `Create key`"
- R-311 failure: "shows `Could not load agent keys.` with a `Retry` action"
- R-312 shows: "heading `Create key`, field `Name` (1 to 60 characters; duplicate names allowed, placeholder `Claude Code on MacBook`), buttons `Cancel` and primary `Create key`"
- R-312 empty: "if `Name` is empty or longer than 60 characters, refuses creation and shows `Enter a name up to 60 characters.`"
- R-312 failure: "keeps the dialog open and shows `Could not create key. Try again.`"
- R-313 shows: "heading `Key created`, hint `Copy it now. It won't be shown again.`, IBM Plex Mono block holding the full raw key (`ihk_` followed by 28 base62 characters) with a `Copy` button (A-25), label `Add it to Claude Code`, IBM Plex Mono block holding the command snippet with the full key: `claude mcp add --transport http iherald https://<subdomain>/mcp --header "Authorization: Bearer <key>"` with a `Copy` button (A-25), and primary button `Done`."
- R-313: "if clipboard copy fails, the text remains selectable for manual copying"
- R-314 shows: "heading `Revoke <key name>?`, copy `Agents using this key will lose access immediately. Revoked keys disappear from the list.`, buttons `Cancel` and danger `#B3322F` `Revoke`"
- R-314 failure: "keeps the dialog open and shows `Could not revoke key. Try again.`"

**Tests:** none — screen and dialog wiring, shown by running

**Done when:** in the browser a key can be created, its command copied, `Done` closed, and the key revoked, with every text above shown at the right moment.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- In the browser at `/keys`: the empty state shows with the MCP address. Create "Claude Code on MacBook": the Key created dialog shows the key and the `claude mcp add …` command with your `PUBLIC_URL`. `Done` returns to the list showing the key with `Created` as today's `20 Dec`-style date and `Last used` as `Never`. Revoke it after confirming: the list is empty again.
