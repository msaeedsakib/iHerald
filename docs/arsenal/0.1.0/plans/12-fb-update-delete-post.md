# Plan 12: fb_update_post and fb_delete_post

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 09
**Covers:** R-235, R-236, R-237, R-238, R-269, R-345, R-346, R-430
**Reads:** spec/functions/tools.md, spec/interfaces.md, spec/quality.md
**Goal:** Agents can change the text of a Facebook Page post made by this app, and delete a Page post.

## Shared names
- **Uses:** `resolvePage(pageId: string): Promise<{ businessId: number; pageId: string; pageToken: string }>` — from Plan 09; `graph`, `TOOL_TIMEOUT_MS` — from Plan 05; `ToolError`, `toolHandler`, `registerTools` — from Plan 08

## Tasks

### Task 1: `fb_update_post` (R-235, R-236, R-269, R-345)
`src/mcp/tools/fb-update-post.ts` takes `page_id`, `post_id` and `message`. Refuse a missing or empty `post_id` or `message` before calling Meta. Resolve the Page token, read `GET /{post_id}?metadata=1`, then send `POST /{post_id}` with `description` when the object's type is a video, or `message` for anything else. Return `{"id": <post_id>, "ok": true}`. Meta's refusal (for example, a post not made by this app) comes back unchanged. Register with `registerFbUpdatePost`.

**Exact values:**
- R-235: "read the object's type first via `GET /{post-id}?metadata=1`, and send `POST /{post-id}` updating `description` if the object is a video or `message` for anything else, returning `{"id": <post_id>, "ok": true}`"
- R-236: "If `fb_update_post` is called with a missing or empty post id or message, then the system shall refuse the call with a tool error before calling Meta."

**Tests:**
- R-235: an object whose metadata type is `video` is updated with `description`, a feed post with `message`, and both return `{"id": <post_id>, "ok": true}`
- R-236: an empty `post_id` or an empty `message` is refused with no Meta call

**Done when:** the tests pass with `fetch` mocked.

### Task 2: `fb_delete_post` (R-237, R-238, R-269, R-346)
`src/mcp/tools/fb-delete-post.ts` takes `page_id` and `post_id`. Refuse a missing or empty `post_id` before calling Meta. Resolve the Page token, send `DELETE /{post_id}`, and return `{"id": <post_id>, "ok": true}`. Register with `registerFbDeletePost`.

**Exact values:**
- R-237: "resolve the Page token (R-203 to R-206) and send `DELETE /{post-id}` to Meta"
- R-238: "If `fb_delete_post` is called with a missing or empty post id, then the system shall refuse the call with a tool error before calling Meta."

**Tests:**
- R-237, R-238: a delete sends `DELETE /{post_id}` with the Page token and returns `{"id": <post_id>, "ok": true}`, and an empty `post_id` is refused with no Meta call

**Done when:** the test passes with `fetch` mocked.

### Task 3: Live check (R-430)
Try both behaviours once against the live Graph API on a test post on one of the owner's Pages: what `metadata.type` Meta gives for a feed post and for a video, and whether `DELETE /{post-id}` works with a Page token. If the live API disagrees with the spec, amend the spec as arsenal:spec describes and note it in the ledger entry. If no live token is available to you, say so in the pull request and the ledger. The phase review then runs the check.

**Exact values:**
- R-430: "Meta API behaviours that documentation could not settle — … deleting a Page post through the API (`DELETE /{post-id}`) … — shall be tried against the live API in the first build plan that needs them; where the live API disagrees with this spec, the spec shall be amended."

**Tests:** none — a one-time manual check against the live API; automated tests never call Meta (R-429)

**Done when:** the ledger entry records the live result, or that the check was handed to the phase review.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- From an MCP client on a real Page: make a text post (by hand, or with `fb_create_post` once Plan 16 has merged), change its text with `fb_update_post`, then delete it with `fb_delete_post`. Both return `{"id": …, "ok": true}`, and the Page shows the change.
