# Plan 17: ig_publish

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 09, Plan 11
**Covers:** R-239, R-240, R-241, R-242, R-243, R-244, R-245, R-246, R-247, R-248, R-249, R-266, R-267, R-347, R-360, R-402
**Reads:** spec/events.md, spec/functions/tools.md, spec/functions/media.md, spec/interfaces.md, spec/quality.md
**Goal:** Agents publish an image, carousel, reel or story to a linked Instagram account. The tool waits up to 5 minutes for Meta to process every video and returns the media id and permalink.

## Shared names
- **Uses:** `resolveInstagram(igUserId: string): Promise<{ businessId: number; igUserId: string; pageId: string; pageToken: string }>` — from Plan 09; `resolveMediaItems(items: string[], platform: "facebook" | "instagram"): Promise<ResolvedMedia[]>`, `ResolvedMedia = { url: string; kind: "image" | "video" | "unknown"; source: "upload" | "outside" }` — from Plan 11; `graph`, `GraphError`, `TOOL_TIMEOUT_MS` — from Plan 05; `ToolError`, `toolHandler`, `registerTools` — from Plan 08

## Tasks

### Task 1: Arguments and media kinds (R-239 to R-244, R-266, R-267, R-360)
`src/mcp/tools/ig-publish.ts` takes `instagram_account_id`, `type`, `media` and an optional `caption`. It accepts nothing else: no scheduling, alt text, collaborators, location, tags, reel cover or first comment. Refuse before calling Meta:
- an unknown `type`
- `image` without exactly one item
- `carousel` with fewer than 2 or more than 20 items
- `reel` without exactly one item
- `story` without exactly one item, or with a `caption`

Resolve media with `resolveMediaItems(media, "instagram")`. Refuse an uploaded video for `image` and an uploaded image for `reel`. Outside URLs count as an image for `image` and a video for `reel`. In a `carousel` or `story`, an outside URL's kind comes from a `HEAD` request's `Content-Type` (`image/*` or `video/*`, within `TOOL_TIMEOUT_MS`). When that does not tell (another type, an error, or a timeout), use the URL path's extension: `.jpg`, `.jpeg`, `.png`, `.webp` for image, `.mp4`, `.mov` for video. When neither tells, refuse.

**Exact values:**
- R-241: "require 2 to 20 media items (images or videos, mixed allowed)"
- R-243: "require exactly one image or video media item and refuse any caption"
- R-267: "`Cannot tell whether <url> is an image or a video`"

**Tests:**
- R-244: a `story` with a caption, a `carousel` with 1 item and with 21 items, an `image` given an uploaded video, a `reel` given an uploaded image, and `type` `post` are each refused with no Meta call
- R-266, R-267: an outside carousel URL whose `HEAD` says `video/mp4` counts as a video, one whose `HEAD` fails but whose path ends `.jpeg` counts as an image, and one with neither is refused with `Cannot tell whether <url> is an image or a video`

**Done when:** the tests pass with `fetch` mocked.

### Task 2: Containers, waiting and publishing (R-245 to R-249, R-347, R-402)
Every Meta call uses the token of the Page the account is linked to. Create containers with `POST /{ig-user-id}/media`:
- `image`: `image_url`, `caption`.
- `reel`: `media_type=REELS`, `video_url`, `caption`.
- `story`: `media_type=STORIES` with `image_url` or `video_url`.
- `carousel`: first each child, with `is_carousel_item=true` plus `image_url`, or `media_type=VIDEO` with `video_url`. Then, once every video child is `FINISHED`, the parent with `media_type=CAROUSEL`, `children` (the child ids, comma-separated) and `caption`.

Wait on every video container by polling `GET /{container-id}?fields=status_code,status` every 5 seconds, under one 5-minute deadline for the whole call. On `ERROR` or `EXPIRED`, stop and publish nothing, and return a tool error saying Meta failed to process the video, naming which media item it was, with the container's `status` on `ERROR` and any Meta error details. If the deadline passes, publish nothing and return a tool error saying video processing timed out after 5 minutes, naming which item. When every container is ready, call `POST /{ig-user-id}/media_publish` with `creation_id`. Then read `GET /{media-id}?fields=permalink`. If that read fails for any reason, still succeed with `permalink: null`. Return `{"media_id": ..., "permalink": ...}`. Register with `registerIgPublish`. Inject the clock and the sleep so tests do not wait.

**Exact values:**
- R-246: "poll `GET /{container-id}?fields=status_code,status` using the Page token of the linked Page every 5 seconds for up to 5 minutes total until every video container reports `FINISHED`"
- R-247: "stop waiting, publish nothing, and return a tool error stating that Meta failed to process the video (carrying the container's `status` subcode on `ERROR` and any Meta error details when given)"
- R-248: "stop waiting, publish nothing, and return a tool error stating that video processing timed out after 5 minutes"
- R-249: "if the permalink read fails (Meta error, unreachable or timeout), the tool shall still succeed and return the Instagram `media_id` with `permalink: null` since the post is already live"

**Tests:**
- R-245: a carousel of one image and one video creates the image child with `is_carousel_item=true`, the video child with `media_type=VIDEO` and `is_carousel_item=true`, and the `CAROUSEL` parent only after the video child reports `FINISHED`
- R-246, R-249: a reel whose container reports `IN_PROGRESS` twice and then `FINISHED` is polled at 5-second steps, published once, and returns `media_id` and `permalink`
- R-247: a video container reporting `ERROR` with a `status` subcode makes the call fail with that subcode, and `media_publish` is never called
- R-248: a container still `IN_PROGRESS` at 5 minutes makes the call fail as timed out, and `media_publish` is never called
- R-249: a failing permalink read after a successful `media_publish` returns `media_id` with `permalink: null`
- R-245: a `story` with an uploaded video sends `media_type=STORIES` and `video_url`, and an `image` sends `image_url` and `caption` with no `media_type`

**Done when:** the tests pass with `fetch`, the clock and the sleep mocked.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- With the local app reachable from the internet at `PUBLIC_URL` (for example through a tunnel, never the production deploy), so Meta can fetch `/media/`, from an MCP client on a real linked account: an `image` from an uploaded PNG publishes and returns a working permalink. A `reel` from an uploaded MP4 waits for processing and then publishes. A `carousel` of an image and a video publishes both.
