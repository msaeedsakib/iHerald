# Plan 16: fb_create_post

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 09, Plan 11
**Covers:** R-222, R-223, R-224, R-225, R-226, R-227, R-228, R-229, R-230, R-231, R-343, R-355, R-420, R-430
**Reads:** spec/functions/tools.md, spec/functions/media.md, spec/interfaces.md, spec/quality.md
**Goal:** Agents publish or schedule text, link, image and video posts on a Facebook Page.

## Shared names
- **Uses:** `resolvePage(pageId: string): Promise<{ businessId: number; pageId: string; pageToken: string }>` — from Plan 09; `resolveMediaItems(items: string[], platform: "facebook" | "instagram"): Promise<ResolvedMedia[]>`, `ResolvedMedia = { url: string; kind: "image" | "video" | "unknown"; source: "upload" | "outside" }` — from Plan 11; `graph`, `TOOL_TIMEOUT_MS` — from Plan 05; `ToolError`, `toolHandler`, `registerTools` — from Plan 08

## Tasks

### Task 1: Arguments and schedule time (R-222, R-223, R-224, R-227, R-228, R-229, R-420)
`src/mcp/tools/fb-create-post.ts` takes `page_id`, `kind`, and optional `message`, `link`, `media` and `schedule_time`. It accepts nothing else. Refuse with a tool error before calling Meta:
- `text`: `message` missing or empty, or any `link` or `media`.
- `link`: `link` missing or not a URL, or any `media`.
- `images`: no `media`, or any `link`.
- `video`: not exactly one `media` item, or any `link`.
- An unknown `kind`.
- A `schedule_time` that is not ISO 8601 with a UTC offset or `Z`, or that is less than 10 minutes or more than 30 days ahead of now (both ends allowed).

Then resolve media with `resolveMediaItems(media, "facebook")`. Refuse an upload of `kind: "video"` in `images`, or of `kind: "image"` in `video`. Outside URLs are not checked.

**Exact values:**
- R-228: "an ISO 8601 timestamp with a UTC offset or `Z` and lies 10 minutes to 30 days ahead of the current time, applying that window to text, link, images and video"
- R-420: "values without an offset or outside that window are refused before Meta is called."
- R-222: "no other publishing options such as audience targeting, location, tags or first comment shall be offered."

**Tests:**
- R-227: `text` without `message`, `link` with `media`, `video` with two items, `images` with an uploaded video, and kind `poll` are each refused with no Meta call
- R-228, R-229: with the clock injected, `schedule_time` exactly 10 minutes ahead and exactly 30 days ahead are accepted, while 9 minutes 59 seconds ahead, 30 days and 1 second ahead, and `2026-12-25T09:00:00` (no offset) are refused

**Done when:** the tests pass.

### Task 2: Posting to Meta (R-223 to R-226, R-230, R-231, R-343, R-355)
With the Page token:
- `text`: `POST /{page-id}/feed` with `message`.
- `link`: `POST /{page-id}/feed` with `link`, and `message` when given.
- `images` (one or many, the same way): for each image, `POST /{page-id}/photos` with `url` and `published=false`, adding `temporary=true` when scheduled. Then one `POST /{page-id}/feed` with `message` when given, and one indexed form parameter per photo in Meta's format: `attached_media[0]` = `{"media_fbid":"<first photo id>"}`, `attached_media[1]` = `{"media_fbid":"<second photo id>"}`, and so on.
- `video`: `POST /{page-id}/videos` with `file_url`, and `description` set from `message` when given.

When scheduled, every kind also sends `published=false` and `scheduled_publish_time` (Unix seconds). Image posts also send `unpublished_content_type=SCHEDULED`. Return `{"id": <post id, or video id for video>}`, plus `schedule_time` (ISO 8601, UTC) when scheduled. Register with `registerFbCreatePost`.

**Exact values:**
- R-225: "upload each image to `/{page-id}/photos` as unpublished (`temporary=true` when scheduled) and attach it to one `/{page-id}/feed` post sending `message` as Meta's `message` (when given)"
- R-226: "post to `/{page-id}/videos` using Meta's `file_url` and sending `message` as Meta's `description` (when given), returning the video id"
- R-230: "send `published=false` and `scheduled_publish_time` as a Unix timestamp to Meta (and `unpublished_content_type=SCHEDULED` with `temporary=true` photos for scheduled single-image and multi-image posts)"
- R-355: "`fb_create_post` returns `{"id": <post or video id>}` plus `schedule_time` (ISO 8601, UTC) when scheduled"

**Tests:**
- R-225: two images make two `photos` calls with `published=false` and one `feed` call with `attached_media[0]` and `attached_media[1]` as `{"media_fbid":"<id>"}` and `message`, returning the feed post id
- R-230: a scheduled single-image post sends `temporary=true` on the photo, and `published=false`, `scheduled_publish_time` (Unix seconds) and `unpublished_content_type=SCHEDULED` on the feed post, and returns `schedule_time`
- R-226: a video post sends `file_url` and `description` to `/{page-id}/videos` and returns the video id
- R-223, R-224: a text post sends only `message` to `/feed`, and a link post sends `link` and `message`

**Done when:** the tests pass with `fetch` mocked.

### Task 3: Live check of video by `file_url` (R-430)
Post one short test video to one of the owner's Pages by `file_url` from an upload's public URL, then delete it. If the live API disagrees with the spec, amend the spec as arsenal:spec describes and note it in the ledger entry. If no live token is available to you, say so in the pull request and the ledger. The phase review then runs the check.

**Exact values:**
- R-430: "Page video posting by `file_url`"

**Tests:** none — a one-time manual check against the live API; automated tests never call Meta (R-429)

**Done when:** the ledger entry records the live result, or that the check was handed to the phase review.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- With the local app reachable from the internet at `PUBLIC_URL` (for example through a tunnel, never the production deploy), so Meta can fetch `/media/`, from an MCP client: a `text` post appears on the Page. An `images` post from an uploaded PNG and an outside JPEG URL appears with both photos. A post with `schedule_time` an hour ahead shows in `fb_list_posts` under `scheduled`. A `video` from an uploaded MP4 returns a video id.
