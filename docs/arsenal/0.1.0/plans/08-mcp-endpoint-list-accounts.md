# Plan 08: MCP endpoint and list_accounts

**Release:** 0.1.0
**Phase:** 2
**Depends on:** Plan 05, Plan 06
**Covers:** R-001, R-004, R-005, R-053, R-147, R-148, R-149, R-182, R-200, R-208, R-209, R-210, R-211, R-265, R-268, R-340, R-341, R-353, R-354, R-355, R-404, R-415, R-425
**Reads:** spec/users.md, spec/events.md, spec/functions/access.md, spec/functions/tools.md, spec/interfaces.md, spec/quality.md
**Goal:** An agent with an access key connects to `/mcp` (stateless Streamable HTTP) and calls `list_accounts`, which returns every business with its Pages and linked Instagram accounts, read live from Meta. A missing or revoked key gets 401.

## Shared names
- **Uses:** `db`, `accessKeys`, `businesses`, `sha256Hex` — from Plan 01; access keys hashed as `sha256Hex(<full key text>)` — from Plan 06; `fetchAccounts(token: string, timeoutMs: number): Promise<MetaPage[]>`, `MetaPage`, `decryptToken`, `GraphError`, `TOOL_TIMEOUT_MS` — from Plan 05
- **Provides:** `class ToolError extends Error {}` and `toolHandler<A>(fn: (args: A) => Promise<unknown>): (args: A) => Promise<CallToolResult>` from `src/mcp/result.ts`. `toolHandler` returns the result as JSON text content. It turns a `ToolError` into a tool error carrying its message, a `GraphError` with `kind: "meta"` into a tool error carrying Meta's message, code and subcode unchanged, and a `GraphError` with `kind: "unreachable"` into the tool error `Could not reach Meta`. Every tool in plans 09 to 17 wraps its handler with it.
- **Provides:** `registerTools(server: McpServer): void` from `src/mcp/tools/index.ts`. Each tool file exports `register<ToolName>(server: McpServer): void` (for example `registerListAccounts`), and each tool plan adds its one line to `registerTools`. Plans 09 to 17 add their tools this way.
- **Provides:** `listBusinesses(): { id: number; name: string; token: string }[]` from `src/businesses/store.ts`: every business in ascending `createdAt` order, token decrypted. Used by plans 09 and 15.
- **Provides:** `src/mcp/tools/list-accounts.ts`. Plan 09 adds the Page cache refresh to it.

## Tasks

### Task 1: `/mcp` endpoint and key auth (R-340, R-425, R-147, R-148, R-149, R-182, R-004, R-005, R-404, R-415)
`src/mcp/endpoint.ts` serves `/mcp` with the official SDK's Streamable HTTP server transport in stateless mode: a new server and transport per request, with `registerTools` applied. Before the SDK sees a request, read `Authorization: Bearer <key>`, hash the key, and look it up. A missing header or an unknown hash answers HTTP 401 `{"error":"invalid access key"}`. A known key lets the request reach every business and every tool. Then, if `lastUsedAt` is empty or at least 1 minute before now, set it to the current time truncated to the minute. A call that has passed the key check runs to the end even if the key is revoked meanwhile: check the key only on arrival.

**Exact values:**
- R-148: "refuse the request with HTTP 401 and JSON body `{"error":"invalid access key"}`"
- R-149: "update the matching access key's `last used at` timestamp if `last used at` is empty or at least 1 minute earlier than the current time, and otherwise leave `last used at` unchanged"; example: "a key whose `last used at` is 2026-12-20 20:05:00 UTC keeps that value on a request at 2026-12-20 20:05:45 UTC and updates to 2026-12-20 20:06:00 UTC on a request at 2026-12-20 20:06:00 UTC."
- R-014 `last used at`: "the last MCP request made with it, to the minute"

**Tests:**
- R-148: requests with no `Authorization` header, a non-Bearer header, or an unknown key answer 401 `{"error":"invalid access key"}`, and a valid key reaches the MCP server
- R-149: with `lastUsedAt` 2026-12-20 20:05:00 UTC, a request at 20:05:45 leaves it unchanged and one at 20:06:00 sets 20:06:00, and an empty `lastUsedAt` is set on the first request

**Done when:** the tests pass.

### Task 2: Tool results and errors (R-200, R-268, R-354, R-053, R-208, R-209, R-353)
Build `src/mcp/result.ts` as Shared names describes. A Meta error goes back as text holding Meta's message, code and subcode unchanged, for example as JSON `{"message": ..., "code": ..., "error_subcode": ...}`. Every tool argument and result key is snake_case.

**Exact values:**
- R-200: "The system shall return every tool result as JSON in MCP text content."
- R-268: "use snake_case JSON keys for tool arguments and results (`page_id`, `instagram_account_id`, `post_id`, `media_id`, `comment_id`, `file_name`, `type`, `media`, `message`, `link`, `caption`, `schedule_time`, `metrics`, `since`, `until`, `limit`, `after`)"
- R-209 unreachable text: "`Could not reach Meta`"

**Tests:**
- R-208, R-209: `toolHandler` returns the JSON text of a successful result, and turns a `ToolError("x")` into a tool error `x`, a Meta `GraphError` (code 190, subcode 463) into a tool error carrying its message, `190` and `463`, and an unreachable `GraphError` into `Could not reach Meta`

**Done when:** the test passes.

### Task 3: `list_accounts` (R-210, R-211, R-265, R-341, R-355, R-001)
`src/mcp/tools/list-accounts.ts` takes no arguments. It calls `fetchAccounts` with `TOOL_TIMEOUT_MS` for every business in parallel, never from a cache, and returns `{"businesses": [...]}` in the order added. Each entry is `{ name, pages: [{ id, name, instagram }] }`, where `instagram` is `{ id, username }` or `null`. A business whose read fails gets `pages: []` and `error`: `Meta rejected the token: <message>` for a Meta error, or `Could not reach Meta`. The other businesses come back normally. No businesses returns `{"businesses": []}`. Plan 09 adds the cache refresh.

**Exact values:**
- R-265: "still return every saved business, giving the failing business an empty Page list and the error `Meta rejected the token: <message>` or `Could not reach Meta`"
- R-355: "`list_accounts` returns `businesses`, each with `name`, `pages` (each with `id`, `name`, and `instagram` as `{"id": ..., "username": ...}` or `null`) and `error` only when that business failed."

**Tests:**
- R-265, R-210: with three businesses where the second's read is rejected (fetch mocked), the result lists all three in `createdAt` order, the second with `pages: []` and `error` `Meta rejected the token: <message>`, and the others with their Pages and no `error`
- R-211: a Page with no `instagram_business_account` comes back with `instagram: null`

**Done when:** the tests pass.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- `curl -i -X POST localhost:4000/mcp` answers 401 `{"error":"invalid access key"}`.
- Create a key on Agent keys, then run `claude mcp add --transport http iherald http://localhost:4000/mcp --header "Authorization: Bearer <key>"` (or use the MCP Inspector). Call `list_accounts`: you get the saved businesses with their Pages and Instagram accounts, and Agent keys shows `Last used` as a relative time. Revoke the key: the next call gets 401.
