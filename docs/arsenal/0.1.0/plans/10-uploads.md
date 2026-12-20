# Plan 10: Uploads

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 08
**Covers:** R-015, R-019, R-040, R-150, R-151, R-152, R-153, R-154, R-155, R-156, R-157, R-158, R-172, R-173, R-176, R-177, R-212, R-213, R-214, R-342, R-355, R-403, R-416
**Reads:** spec/data.md, spec/lifecycles.md, spec/events.md, spec/functions/media.md, spec/functions/tools.md, spec/interfaces.md, spec/quality.md
**Goal:** An agent calls `create_upload` and sends the file by HTTP PUT to the one-time link. The file lands in the state directory, and the hourly cleanup deletes uploads after 7 days and links that expired unused.

## Shared names
- **Uses:** `getEnv()`, `db`, `uploads`, `randomBase62`, `sha256Hex` — from Plan 01; `runCleanup` in `src/cleanup.ts` — from Plan 04; `ToolError`, `toolHandler`, `registerTools` — from Plan 08
- **Provides**, from `src/media/uploads.ts`:
  - `mediaFilePath(fileName: string): string`: `<stateDir>/<fileName>`, for example `mediaFilePath("4kQ9sV2mXr7Lp0bTz8NcYw.png")`. Used by Plan 11.
  - `publicMediaUrl(fileName: string): string`: `<PUBLIC_URL>/media/<fileName>`. Used by Plan 11.
  - `isUploadInFlight(mediaId: string): boolean`: true while any PUT for that upload is still receiving its body. Used by Plan 11.
  - `MAX_UPLOAD_BYTES = 314_572_800`.

## Tasks

### Task 1: `create_upload` (R-150 to R-154, R-212 to R-214, R-342, R-355)
`src/mcp/tools/create-upload.ts` takes `file_name` and `type`. Refuse, with a tool error and no record, a `type` outside the table or a `file_name` that is missing, empty or longer than 255 characters. Otherwise create the upload: a 22-character base62 `mediaId`, a 32-character base62 upload token stored only as its SHA-256 hash, the extension from the table, `linkExpiresAt` = `createdAt` + 15 minutes, empty `size` and `receivedAt`, and `hasJpegCopy` no. Register with `registerCreateUpload`.

**Exact values:**
- R-151:

  | Accepted `type` | Public `extension` |
  |-----------------|--------------------|
  | `image/jpeg` | `jpg` |
  | `image/png` | `png` |
  | `image/webp` | `webp` |
  | `video/mp4` | `mp4` |
  | `video/quicktime` | `mov` |
- R-150 example: "an upload created at 2026-12-20 20:10 UTC has `link expires at` set to 2026-12-20 20:25 UTC."
- R-342: "returns JSON with the one-time upload URL (`https://<subdomain>/upload/<token>`, valid for 15 minutes), `media_id`, the public URL (`https://<subdomain>/media/<media_id>.<ext>`), `file_name` and the link expiry time as `expires_at` (ISO 8601, UTC)."
- R-355: "`create_upload` returns the one-time upload URL as `upload_url` and the public URL as `url`"

**Tests:**
- R-150, R-154: an upload created at 2026-12-20 20:10 UTC stores `linkExpiresAt` 20:25 UTC and only the token's hash, and returns `upload_url`, `media_id` (22 base62 characters), `url` ending `/media/<media_id>.png`, `file_name` and `expires_at` `2026-12-20T20:25:00.000Z`
- R-152, R-213: `type` `image/gif` is refused and no row is created
- R-153, R-214: a 255-character `file_name` is accepted, while a 256-character, an empty and a missing one are refused with no row

**Done when:** the tests pass.

### Task 2: Receiving the PUT (R-155 to R-158, R-176, R-177, R-040, R-403, R-416)
Add `PUT /upload/:token` to `src/server.ts`, handled in `src/media/uploads.ts`. Bun's default `maxRequestBodySize` is 128 MB, so set it on `Bun.serve` to 512 MiB (check the option with `ctx7`). That lets 300 MB uploads through and leaves the checks below, not Bun, to decide 404, 415 and 413. Read the body as a stream so it is never held in memory whole. Look the upload up by `sha256Hex(token)`, then check in this order:
1. Unknown token, `receivedAt` already set, or a PUT starting at or after `linkExpiresAt`: answer 404.
2. `Content-Type` (media type only, ignoring parameters and case) differs from the declared `type`: answer 415.
3. `Content-Length` above `MAX_UPLOAD_BYTES`: answer 413 without reading the body.

Then stream the body to a temporary file `<mediaId>.<ext>.<random>.part` in the state directory, counting bytes. Mark the upload in flight for the whole read. More than `MAX_UPLOAD_BYTES` aborts with 413, and 0 bytes answers 400; both delete the temporary file and leave the link usable. When the body is complete, in one statement set `size` and `receivedAt` where `receivedAt` is still empty. If that updates the row, rename the temporary file to `<mediaId>.<ext>` and answer 201. If it does not (another PUT finished first), delete the temporary file and answer 404. Expiry is checked only when the PUT starts, so a PUT that started in time may finish after `linkExpiresAt`.

**Exact values:**
- R-155 success: "answer HTTP 201 with `{"media_id": "<media id>", "url": "https://<subdomain>/media/<media id>.<extension>"}`"
- R-157 example: "a 314,572,800-byte video (300 × 1,024 × 1,024 bytes) is accepted; a 314,572,801-byte video is refused with HTTP 413."
- R-156: "refuse the request with HTTP 415, write no file, and keep the upload link usable until `link expires at`."
- R-177: "refuse the request with HTTP 400, write no file, and keep the upload link usable until `link expires at`."
- R-158: "If an HTTP PUT starts at `/upload/<token>` with an unknown token, for an upload whose `received at` is already set, or for an upload whose `link expires at` has already passed when the PUT starts, then the system shall refuse the request with HTTP 404 (a PUT that started before `link expires at` is allowed to finish, R-155)."
- R-176: "let the first to finish use up the link and save its file, refuse the other with HTTP 404, and discard the other's data."

**Tests:**
- R-155, R-158: a valid PUT answers 201 with `media_id` and `url`, writes `<mediaId>.png` with the exact bytes, records `size` and `receivedAt`, and a second PUT to the same link answers 404
- R-156: a PUT with `Content-Type: image/jpeg` to a `image/png` upload answers 415, writes nothing, and a correct PUT afterwards succeeds
- R-157: a streamed body of 314,572,800 bytes is accepted, while one of 314,572,801 bytes answers 413, leaves no file, and leaves the link usable
- R-177: an empty body answers 400 and the link stays usable
- R-158, R-040: a PUT starting exactly at `linkExpiresAt` answers 404, while a PUT that starts before `linkExpiresAt` and finishes after it answers 201
- R-176: two PUTs streaming at once give one 201 and one 404, and exactly one file remains

**Done when:** the tests pass.

### Task 3: Upload cleanup (R-172, R-173, R-019)
Add two steps to `runCleanup` in `src/cleanup.ts`:
- Delete every upload whose `receivedAt` is more than 7 days before now: its row, `<mediaId>.<ext>`, and `<mediaId>.jpg` if present.
- Delete every upload whose `receivedAt` is empty and whose `linkExpiresAt` has passed, unless `isUploadInFlight(mediaId)`.

A missing file is not an error.

**Exact values:**
- R-172: "delete every upload whose `received at` is more than 7 days earlier than the current time, removing its database row, `<media id>.<extension>`, and `<media id>.jpg` if present (R-019)"
- R-173: "delete every upload record whose `received at` is empty and whose `link expires at` has passed, leaving alone any upload whose file is currently being received by an in-flight PUT"

**Tests:**
- R-172: an upload received 7 days and 1 second ago loses its row, file and `.jpg` copy, while one received 6 days ago is kept
- R-173: an expired upload with no file is deleted, an expired upload whose PUT is in flight is kept, and an unexpired upload with no file is kept

**Done when:** the tests pass.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- From an MCP client, call `create_upload` with `file_name` `launch-poster.png` and `type` `image/png`. Then `curl -i -X PUT -H 'Content-Type: image/png' --data-binary @launch-poster.png <upload_url>` answers 201 with `media_id` and `url`, and the file is in `STATE_DIR`. The same curl again answers 404.
