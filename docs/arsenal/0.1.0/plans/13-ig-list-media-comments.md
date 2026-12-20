# Plan 13: ig_list_media and comments

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 09
**Covers:** R-250, R-251, R-252, R-253, R-254, R-255, R-256, R-257, R-258, R-269, R-348, R-349, R-350, R-351, R-355, R-430
**Reads:** spec/functions/tools.md, spec/interfaces.md, spec/quality.md
**Goal:** Agents can list recent Instagram posts, and list, reply to, hide, unhide and delete comments on Facebook Page posts and Instagram posts.

## Shared names
- **Uses:** `resolveInstagram(igUserId: string): Promise<{ businessId: number; igUserId: string; pageId: string; pageToken: string }>` , `accountTarget(args: { page_id?: string; instagram_account_id?: string }): { kind: "page"; id: string } | { kind: "instagram"; id: string }` (synchronous, no Meta call, throws `Give exactly one of page_id and instagram_account_id`) and `resolveAccount(target: { kind: "page"; id: string } | { kind: "instagram"; id: string }): Promise<{ kind: "page"; pageId: string; pageToken: string } | { kind: "instagram"; igUserId: string; pageId: string; pageToken: string }>` — from Plan 09. In every comment tool, call `accountTarget` first, run all other argument checks, and only then call `resolveAccount`; `graph`, `TOOL_TIMEOUT_MS` — from Plan 05; `ToolError`, `toolHandler`, `registerTools` — from Plan 08

## Tasks

### Task 1: `ig_list_media` (R-250, R-251, R-348, R-355)
`src/mcp/tools/ig-list-media.ts` takes `instagram_account_id`, an optional `limit` (1 to 100, default 25) and an optional `after`. Refuse a `limit` outside 1 to 100 before calling Meta. Resolve the token of the linked Page and read `GET /{ig-user-id}/media` with fields such as `id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count`, plus `limit` and `after`. Return `{"media": [...]}` with Meta's field names, and `after` only when Meta reports a next page. Register with `registerIgListMedia`.

**Exact values:**
- R-250: "25 items by default and at most 100, with Meta's paging cursor when more posts exist"
- R-251: "If `ig_list_media` is called with a `limit` less than 1 or greater than 100, then the system shall refuse the call with a tool error before calling Meta."

**Tests:**
- R-251, R-250: `limit` 0 and 101 are refused with no Meta call, no `limit` sends 25, the call uses the linked Page's token, and `after` is returned only when Meta's answer has a next page

**Done when:** the test passes with `fetch` mocked.

### Task 2: `list_comments` (R-252, R-253, R-254, R-349, R-355)
`src/mcp/tools/list-comments.ts` takes exactly one of `page_id` and `instagram_account_id` (checked through `accountTarget`), plus `post_id`, an optional `limit` and an optional `after`. Refuse an empty `post_id`, or a `limit` below 1, above 100 for Facebook, or above 50 for Instagram, before calling Meta. Default `limit` is 25.
- Facebook: `GET /{post_id}/comments` with `filter=toplevel` and fields such as `id,message,created_time,from,is_hidden,comment_count,comments{id,message,created_time,from,is_hidden}`.
- Instagram: `GET /{post_id}/comments` with fields such as `id,text,timestamp,username,hidden,replies{id,text,timestamp,username,hidden}`.

Return `{"comments": [...]}` with Meta's field names, each comment with its replies and its hidden flag, plus `after` only when there is a next page. Register with `registerListComments`.

**Exact values:**
- R-252: "25 items by default and at most 100 for a Facebook Page post or at most 50 for an Instagram post"
- R-253: "The system shall include each top-level comment's replies and include hidden comments marked as hidden in `list_comments`."
- R-254: "refused with `Give exactly one of page_id and instagram_account_id`"

**Tests:**
- R-254: both ids or neither is refused with `Give exactly one of page_id and instagram_account_id`, an empty `post_id` is refused, `limit` 0 is refused on both platforms, and Facebook `limit` 100 passes while 101 is refused, and Instagram `limit` 50 passes while 51 is refused, all with no Meta call for the refusals
- R-253: the Facebook request asks for top-level comments with replies and `is_hidden`, and the Instagram request asks for replies and `hidden`

**Done when:** the tests pass with `fetch` mocked.

### Task 3: `reply_comment` and `moderate_comment` (R-255 to R-258, R-269, R-350, R-351)
`src/mcp/tools/reply-comment.ts` takes exactly one of the two ids, plus `comment_id` and `message`. Refuse an empty `comment_id` or `message`. Facebook sends `POST /{comment_id}/comments` with `message`. Instagram sends `POST /{comment_id}/replies` with `message`. Return Meta's answer as JSON.

`src/mcp/tools/moderate-comment.ts` takes exactly one of the two ids, plus `comment_id` and `action`. Refuse an empty `comment_id`, or an `action` other than `hide`, `unhide` or `delete`. `hide` and `unhide` send `POST /{comment_id}` with `is_hidden=true|false` on Facebook, or `hide=true|false` on Instagram. `delete` sends `DELETE /{comment_id}` on both. Return `{"id": <comment_id>, "ok": true}`.

Register with `registerReplyComment` and `registerModerateComment`.

**Exact values:**
- R-256: "refused with `Give exactly one of page_id and instagram_account_id`), or with a missing or empty `comment_id` or `message`"
- R-258: "an `action` other than `hide`, `unhide` or `delete`, or a missing or empty `comment_id`"
- R-257: "return `{"id": <comment_id>, "ok": true}` (R-269)"

**Tests:**
- R-255, R-256: a Facebook reply posts to `/{comment_id}/comments` and an Instagram reply to `/{comment_id}/replies`, each with the Page token, and an empty `message` is refused with no Meta call
- R-257, R-258: `hide` sends `is_hidden=true` on Facebook and `hide=true` on Instagram, `delete` sends `DELETE`, each returns `{"id": <comment_id>, "ok": true}`, and `action` `archive` is refused with no Meta call

**Done when:** the tests pass with `fetch` mocked.

### Task 4: Live check (R-430)
Check once against the live Graph API whether a hidden comment on one of the owner's Facebook Page posts comes back from `/{post-id}/comments` with a readable `is_hidden` when read with the Page token. If the live API disagrees with the spec, amend the spec as arsenal:spec describes and note it in the ledger entry. If no live token is available to you, say so in the pull request and the ledger. The phase review then runs the check.

**Exact values:**
- R-430: "whether hidden Facebook comments are listed with a readable `is_hidden`"

**Tests:** none — a one-time manual check against the live API; automated tests never call Meta (R-429)

**Done when:** the ledger entry records the live result, or that the check was handed to the phase review.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- From an MCP client on a real account: `ig_list_media` lists recent posts. `list_comments` on a post with comments lists them with replies. `reply_comment` posts a reply that shows on the post. `moderate_comment` with `hide`, then `unhide`, toggles the comment's hidden flag in a second `list_comments`.
