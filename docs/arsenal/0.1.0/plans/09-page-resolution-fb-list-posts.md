# Plan 09: Page resolution and fb_list_posts

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 08
**Covers:** R-020, R-138, R-139, R-140, R-181, R-201, R-202, R-203, R-204, R-205, R-206, R-207, R-210, R-232, R-233, R-234, R-344, R-355, R-401
**Reads:** spec/data.md, spec/events.md, spec/functions/access.md, spec/functions/tools.md, spec/interfaces.md, spec/quality.md
**Goal:** Tools find the Page token for a Page id or Instagram user id through a 5-minute memory cache over every business's `me/accounts`, and `fb_list_posts` lists a Page's scheduled and published posts.

## Shared names
- **Uses:** `fetchAccounts(token: string, timeoutMs: number): Promise<MetaPage[]>`, `MetaPage`, `graph`, `GraphError`, `TOOL_TIMEOUT_MS` — from Plan 05; `listBusinesses(): { id: number; name: string; token: string }[]`, `ToolError`, `toolHandler`, `registerTools`, `src/mcp/tools/list-accounts.ts` — from Plan 08
- **Provides**, from `src/meta/page-cache.ts`:
  - `resolvePage(pageId: string): Promise<{ businessId: number; pageId: string; pageToken: string }>`: used by plans 12, 13, 14 and 16.
  - `resolveInstagram(igUserId: string): Promise<{ businessId: number; igUserId: string; pageId: string; pageToken: string }>`: used by plans 13, 14 and 17.
  - `accountTarget(args: { page_id?: string; instagram_account_id?: string }): { kind: "page"; id: string } | { kind: "instagram"; id: string }`: synchronous and makes no Meta call. It throws `ToolError("Give exactly one of page_id and instagram_account_id")` when both or neither are given. Tools call it first so they know the platform for their other checks before anything reaches Meta. Used by plans 13 and 14.
  - `resolveAccount(target: { kind: "page"; id: string } | { kind: "instagram"; id: string }): Promise<{ kind: "page"; pageId: string; pageToken: string } | { kind: "instagram"; igUserId: string; pageId: string; pageToken: string }>`: resolves the result of `accountTarget` through `resolvePage` or `resolveInstagram`. Tools call it only after all their argument checks pass. Used by plans 13 and 14.
  - `dropPageCache(): void`: used by Plan 15.
  - `cacheGeneration(): number` and `storeAccounts(businessId: number, pages: MetaPage[], generation: number): void`: `storeAccounts` writes only if `generation` still equals `cacheGeneration()`. Used by `list_accounts` here.

## Tasks

### Task 1: Page cache and resolution (R-020, R-138 to R-140, R-181, R-201 to R-207, R-401)
In memory, per business: its Pages with each Page token and linked Instagram account, and the time they were cached. An entry lives 5 minutes. `dropPageCache` empties everything and increments the generation. Note the generation before each `me/accounts` read, and store the answer only if the generation is unchanged when it returns.

To resolve an id:
1. Look in the live entries for every business, in ascending `createdAt` order. The first business whose entry has the Page id (or a Page linked to the Instagram user id) wins. Return that Page's token. For an Instagram id, return the token of the Page it is linked to.
2. If the id is not found, refresh every business in parallel from `me/accounts` (once, with `TOOL_TIMEOUT_MS`), store each success (subject to the generation check), and skip each failure. Then look again in `createdAt` order in the answers this refresh just received, not in the cache: a drop during the refresh keeps those answers out of the cache but must not lose this call's result.
3. Still not found: if any business failed, throw the failure of the first failing business in `createdAt` order (its `GraphError` unchanged). Otherwise throw `ToolError("No business reaches <id>")`.

A call keeps the token it resolved until it finishes. Tools take Page ids and Instagram user ids only, never a business id.

**Exact values:**
- R-138 example: "a business's Pages cached at 2026-12-20 20:00 UTC are reused from memory until 2026-12-20 20:05 UTC, after which the next lookup refreshes them from `me/accounts`."
- R-206: "if at least one business's `me/accounts` call failed, the system shall return the failure of the first failing business in the order added (Meta's message, code and subcode unchanged, or `Could not reach Meta`), and only when every business answered without failure shall it refuse the call with the tool error `No business reaches <id>`."
- R-205: "Where more than one business's token reaches the same Page or linked Instagram account, the system shall use the business added first"
- R-181: "If a `me/accounts` answer was requested before the Page cache was dropped (R-132, R-136), then the system shall not write that answer to the cache when it returns."
- R-254 and others: "`Give exactly one of page_id and instagram_account_id`"

**Tests:**
- R-138, R-203: a Page cached at 20:00 resolves at 20:04:59 without calling `me/accounts`, and at 20:05:00 triggers a refresh (clock injected)
- R-204: a Page id missing from the cache refreshes every business once and resolves through the business that now reaches it
- R-206: when no business reaches the id and every business answered, the error is `No business reaches <id>`. When the first and third of three businesses fail, the error is the first business's Meta error unchanged
- R-205: a Page reached by two businesses resolves to the one with the earlier `createdAt`
- R-181: a lookup whose `me/accounts` answer returns after `dropPageCache()` was called still resolves from that answer, but the answer is not cached, so the next lookup reads `me/accounts` again
- R-203: an Instagram user id resolves to the Page token of the Page it is linked to
- R-254: `accountTarget` with both ids or with neither throws `Give exactly one of page_id and instagram_account_id`, and makes no Meta call

**Done when:** the tests pass with `fetch` mocked.

### Task 2: `list_accounts` refreshes the cache (R-210, R-202)
In `src/mcp/tools/list-accounts.ts`, note `cacheGeneration()` before the live reads and call `storeAccounts` for each business that succeeded. It still never serves from the cache.

**Exact values:**
- R-210: "refresh the in-memory Page cache with each successful result unless a cache drop occurred after the request started (R-207)"

**Tests:**
- R-210: after `list_accounts`, resolving one of the returned Page ids makes no `me/accounts` call

**Done when:** the test passes.

### Task 3: `fb_list_posts` (R-232, R-233, R-234, R-344, R-355)
`src/mcp/tools/fb-list-posts.ts` takes `page_id`, an optional `limit` (whole number 1 to 100, default 25) and an optional `after`. Refuse a `limit` outside 1 to 100 before calling Meta. Resolve the Page token, then read both lists:
- `scheduled`: every scheduled post from `/{page-id}/scheduled_posts`, following paging to the end.
- `published`: `/{page-id}/published_posts` with `limit` and, when given, `after`.

Request fields such as `id,message,created_time,scheduled_publish_time,permalink_url`, and return each item with Meta's own field names. Return `after` (Meta's `paging.cursors.after`) only when Meta reports a next page of published posts. Register with `registerFbListPosts`.

**Exact values:**
- R-233: "return 25 published posts by default in `fb_list_posts`, accept a `limit` up to 100, and return Meta's paging cursor for the next page when more published posts exist"
- R-234: "If `fb_list_posts` is called with a limit less than 1 or greater than 100, then the system shall refuse the call with a tool error before calling Meta."
- R-355: "`fb_list_posts` returns lists `scheduled` and `published` … each with `after` holding Meta's next-page cursor only when more items exist"

**Tests:**
- R-234, R-233: `limit` 0 and 101 are refused with no Meta call, `limit` 1 and 100 are sent as given, no `limit` sends 25, `after` is forwarded, and `after` is returned only when Meta's answer has a next page

**Done when:** the test passes.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- With a real business saved and an MCP client connected: `list_accounts`, then `fb_list_posts` with one of its Page ids, returns `scheduled` and `published` lists from Meta. `fb_list_posts` with `page_id` `123` returns `No business reaches 123`.
