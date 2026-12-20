# Plan 11: Media serving and media items

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 10
**Covers:** R-006, R-040, R-159, R-160, R-161, R-162, R-163, R-164, R-165, R-166, R-167, R-168, R-169, R-170, R-178, R-179, R-215, R-216, R-217, R-218, R-219, R-220, R-221, R-360, R-416
**Reads:** spec/users.md, spec/data.md, spec/lifecycles.md, spec/functions/media.md, spec/functions/tools.md, spec/interfaces.md, spec/quality.md
**Goal:** Uploaded files are served publicly at `/media/` for 7 days. The posting tools get one function that turns media items into the URLs Meta should fetch, converting PNG and WebP uploads to JPEG where Meta needs it.

## Shared names
- **Uses:** `getEnv()`, `db`, `uploads` — from Plan 01; `mediaFilePath(fileName: string): string`, `publicMediaUrl(fileName: string): string`, `isUploadInFlight(mediaId: string): boolean` — from Plan 10; `ToolError` — from Plan 08
- **Provides:** `type ResolvedMedia = { url: string; kind: "image" | "video" | "unknown"; source: "upload" | "outside" }` and `resolveMediaItems(items: string[], platform: "facebook" | "instagram"): Promise<ResolvedMedia[]>` from `src/media/items.ts`. Uploads get `kind` from their type. Outside URLs get `kind: "unknown"`. It throws `ToolError` with the exact messages below, before any Meta call. Used by plans 16 and 17.

## Tasks

### Task 1: Serving `/media/*` (R-159, R-160, R-161, R-006, R-416, R-040)
Add GET and HEAD `/media/:file` to `src/server.ts`, handled in `src/media/serve.ts`, with no sign-in or key. `<mediaId>.<extension>` is served when the upload exists, has `receivedAt`, and `receivedAt` is less than 7 days ago. `<mediaId>.jpg` (for an upload whose extension is not `jpg`) is served under the same conditions plus `hasJpegCopy` yes. The response carries the declared `type` (or `image/jpeg` for the copy) as `Content-Type`, `X-Content-Type-Options: nosniff`, and Range support (206 with `Content-Range` for a byte range). HEAD gives the same status and headers as GET with no body. Everything else under `/media/` answers 404, from the exact moment the file is 7 days old, without waiting for cleanup. Check with `ctx7` whether Bun's `Response(Bun.file(...))` handles Range itself.

**Exact values:**
- R-159: "serve the file without sign-in or an access key, with the upload's declared `type` as `Content-Type`, header `X-Content-Type-Options: nosniff`, and HTTP Range support, with HEAD answering with the same status and headers as GET"
- R-161: "If an HTTP GET or HEAD arrives at `/media/*` for an unknown, not-yet-received, deleted, or 7-day-old-or-older file (even before the hourly cleanup removes it), then the system shall return HTTP 404."

**Tests:**
- R-159: a received PNG upload answers GET with its bytes, `Content-Type: image/png` and `X-Content-Type-Options: nosniff`, a `Range: bytes=0-9` request answers 206 with 10 bytes, and HEAD answers the same headers with no body
- R-161: the same upload answers 404 at exactly 7 days after `receivedAt`, and 404 also comes back for an upload still waiting for its file and for an unknown id
- R-160: `/media/<id>.jpg` answers 404 while `hasJpegCopy` is no, and serves `image/jpeg` once it is yes

**Done when:** the tests pass.

### Task 2: Resolving media items (R-162 to R-165, R-179, R-215 to R-219, R-221)
`resolveMediaItems` handles each item in order:
1. Starts with `http://`: throw `Media URLs must use https://`.
2. Starts with `<PUBLIC_URL>/media/`: take the media id from the file name and go on as an upload.
3. Any other `https://` URL: pass it through unchanged (`source: "outside"`, `kind: "unknown"`). Never download, host, convert, resize or crop it.
4. Anything else is taken as a media id. Unknown, deleted, `receivedAt` 7 days old or more, or empty `receivedAt` with `linkExpiresAt` passed and no PUT in flight: throw `Unknown media <id>`. Empty `receivedAt` while the link has not expired, or while a PUT is in flight even past expiry: throw `Media <id> has no file yet`.

`<id>` is the media id, or the string as given when it is not a media id.

**Exact values:**
- R-217: "`Media URLs must use https://`"
- R-218: "`Unknown media <id>`"
- R-219: "`Media <id> has no file yet`"
- R-165: "pass that URL straight to Meta without downloading, hosting or converting it, and return any Meta error as is"

**Tests:**
- R-162, R-216: a media id and the app's own `/media/<id>.png` URL resolve to the same upload URL with `kind: "image"`
- R-163, R-218: an unknown id, an upload received 7 days ago, an upload whose link expired without a file, and the string `hello` each throw `Unknown media <id>`
- R-164, R-219: an upload with no file and an unexpired link, and an upload whose PUT is in flight past its expiry, throw `Media <id> has no file yet`
- R-179, R-217: `http://example.com/a.jpg` throws `Media URLs must use https://`
- R-165, R-221: `https://example.com/a.png` comes back unchanged with `source: "outside"`

**Done when:** the tests pass.

### Task 3: JPEG copies (R-166, R-167, R-168, R-169, R-170, R-178, R-220)
In `resolveMediaItems`, an uploaded `image/png` or `image/webp` going to Instagram, or an uploaded `image/webp` going to Facebook, needs JPEG. If `hasJpegCopy` is no, convert with `sharp` at quality 90, with no resize or crop, to a temporary file, rename it to `<mediaId>.jpg`, then set `hasJpegCopy` to yes. Return `publicMediaUrl("<mediaId>.jpg")`. If `hasJpegCopy` is already yes, reuse the copy. If `sharp` cannot decode the file, remove any partial output, leave `hasJpegCopy` no, and throw `Could not convert media <id> to JPEG`. Every other upload (`image/jpeg`, `video/mp4`, `video/quicktime` on either platform, `image/png` on Facebook) returns its own public URL. Meta's own errors about sizes or aspect ratios come back unchanged through `toolHandler`.

**Exact values:**
- R-166: "convert the file to JPEG at quality 90 using `sharp`, save it in the state directory as `<media id>.jpg`, set `has JPEG copy` to yes, and give Meta the URL `https://<subdomain>/media/<media id>.jpg`"
- R-178: "`Could not convert media <id> to JPEG`"
- R-169: "The system shall never resize or crop any uploaded image or video."

**Tests:**
- R-166, R-167: a PNG upload resolved for Instagram creates `<id>.jpg` with the same pixel dimensions, sets `hasJpegCopy`, returns the `.jpg` URL, and a second call does not convert again
- R-168, R-220: a PNG upload resolved for Facebook returns its `.png` URL and makes no copy, while a WebP upload resolved for Facebook returns a `.jpg` URL
- R-178: an upload of type `image/png` holding bytes that are not an image throws `Could not convert media <id> to JPEG`, leaves no `.jpg` file, and keeps `hasJpegCopy` no

**Done when:** the tests pass.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- Upload a PNG through `create_upload` and curl (as in Plan 10). `curl -I <url>` shows `Content-Type: image/png` and `X-Content-Type-Options: nosniff`, and `curl -H 'Range: bytes=0-9' -i <url>` answers 206. Set its `receivedAt` back 7 days in the database: the same URL answers 404.
