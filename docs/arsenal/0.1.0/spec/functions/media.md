# Functions — Media Uploads, Hosting and Cleanup

This file covers creating one-time upload links through `create_upload`, receiving local files by HTTP PUT, serving uploaded files publicly at `/media/`, converting uploaded PNG and WebP images to JPEG when Meta requires it, passing outside URLs straight to Meta, and hourly cleanup after 7 days. Tool argument tables live in `interfaces.md`.

## Creating an upload link

Agents upload local images and videos by calling `create_upload` with a file name and type, receiving a one-time upload URL valid for 15 minutes along with the upload's `media id` and public URL (D-03, D-37).

- **R-150** When an agent calls `create_upload` with a `file name` of 1 to 255 characters and an accepted `type` from R-151, the system shall create an upload record (R-015) with a random 22-character base62 `media id`, a random 32-character base62 upload token stored only as its SHA-256 `upload token hash` (R-021), `extension` mapped from `type` per R-151, `link expires at` set to `created at` plus 15 minutes, empty `size`, empty `received at`, and `has JPEG copy` set to no (opposite cases: R-152, R-153). (D-03, D-37, D-38, A-38, A-41)
  Example: an upload created at 2026-12-20 20:10 UTC has `link expires at` set to 2026-12-20 20:25 UTC.
- **R-151** The system shall accept only these file types in `create_upload` and derive each upload's public `extension` from its `type` as shown below. (D-38, A-38)

| Accepted `type` | Media kind | Public `extension` |
|-----------------|------------|--------------------|
| `image/jpeg` | JPEG image | `jpg` |
| `image/png` | PNG image | `png` |
| `image/webp` | WebP image | `webp` |
| `video/mp4` | MP4 video | `mp4` |
| `video/quicktime` | MOV video | `mov` |

- **R-152** If `create_upload` receives a `type` not listed in R-151, then the system shall refuse the call and create no upload record. (D-38, A-38)
- **R-153** If `create_upload` receives an empty `file name` or one longer than 255 characters, then the system shall refuse the call and create no upload record. (A-38, A-69)
- **R-154** When `create_upload` succeeds, the system shall return the one-time upload URL `https://<subdomain>/upload/<token>`, the `media id`, the public URL `https://<subdomain>/media/<media id>.<extension>`, the given `file name`, keeping `file name` only to show back to the agent, and the link's expiry time as `expires_at` (opposite cases: R-152, R-153). (D-03, D-37, D-42, A-38, A-39, A-69)

## Receiving the file (HTTP PUT)

The agent sends the local file with an HTTP PUT to `https://<subdomain>/upload/<token>` (D-37, A-39). Only a successful PUT uses up the link; a PUT refused for an empty body, wrong content type or excessive size leaves the link usable until it expires (A-39, A-55).

- **R-155** When an HTTP PUT starts at `/upload/<token>` for an upload whose `upload token hash` matches the SHA-256 hash of `<token>`, whose `received at` is empty, and whose `link expires at` has not passed when the PUT starts (allowing the PUT to finish even if `link expires at` passes while the body is being received), with a `Content-Type` matching the upload's declared `type` and a body of 1 byte to 300 MB (314,572,800 bytes), the system shall write the file to the state directory as `<media id>.<extension>`, record `size` and `received at`, consume the link so later PUTs fail, and answer HTTP 201 with `{"media_id": "<media id>", "url": "https://<subdomain>/media/<media id>.<extension>"}` (opposite cases: R-156, R-157, R-158, R-176, R-177). (D-37, D-39, A-09, A-39, A-41, A-71, A-78)
- **R-176** If two HTTP PUTs arrive at the same `/upload/<token>` link at once, then the system shall let the first to finish use up the link and save its file, refuse the other with HTTP 404, and discard the other's data. (A-55)
- **R-156** If an HTTP PUT arrives at `/upload/<token>` whose `Content-Type` differs from the upload's declared `type`, then the system shall refuse the request with HTTP 415, write no file, and keep the upload link usable until `link expires at`. (A-39)
- **R-157** If an HTTP PUT arrives at `/upload/<token>` whose body is over 300 MB (314,572,800 bytes), then the system shall refuse the request with HTTP 413, write no file, and keep the upload link usable until `link expires at`. (D-39, A-39)
  Example: a 314,572,800-byte video (300 × 1,024 × 1,024 bytes) is accepted; a 314,572,801-byte video is refused with HTTP 413.
- **R-177** If an HTTP PUT arrives at a valid, unused, unexpired `/upload/<token>` link with an empty body (0 bytes), then the system shall refuse the request with HTTP 400, write no file, and keep the upload link usable until `link expires at`. (A-55)
- **R-158** If an HTTP PUT starts at `/upload/<token>` with an unknown token, for an upload whose `received at` is already set, or for an upload whose `link expires at` has already passed when the PUT starts, then the system shall refuse the request with HTTP 404 (a PUT that started before `link expires at` is allowed to finish, R-155). (D-37, A-39, A-78)

## Public serving at /media/

Each uploaded file is served publicly at `https://<subdomain>/media/<media id>.<extension>` without authentication so Meta can fetch it; the random 22-character base62 `media id` keeps URLs unguessable (D-42, A-40, A-41).

- **R-159** When an HTTP GET or HEAD arrives at `/media/<media id>.<extension>` for an existing uploaded file whose `received at` is less than 7 days ago, the system shall serve the file without sign-in or an access key, with the upload's declared `type` as `Content-Type`, header `X-Content-Type-Options: nosniff`, and HTTP Range support, with HEAD answering with the same status and headers as GET (opposite case: R-161). (D-42, A-40, A-53, A-61)
- **R-160** When an HTTP GET or HEAD arrives at `/media/<media id>.jpg` for an upload whose `has JPEG copy` is yes and whose `received at` is less than 7 days ago, the system shall serve the JPEG copy without sign-in or an access key, with `Content-Type: image/jpeg`, header `X-Content-Type-Options: nosniff`, and HTTP Range support, with HEAD answering with the same status and headers as GET (opposite case: R-161). (D-40, D-42, A-37, A-40, A-53, A-61)
- **R-161** If an HTTP GET or HEAD arrives at `/media/*` for an unknown, not-yet-received, deleted, or 7-day-old-or-older file (even before the hourly cleanup removes it), then the system shall return HTTP 404. (A-40, A-53, A-61)

## Resolving media items and JPEG conversion

Posting tools accept either an upload's `media id` or a public `https://` URL (D-44, A-30). Uploaded PNG and WebP images are converted to JPEG automatically with `sharp` the first time a tool needs JPEG, with no resizing or cropping; outside URLs are passed to Meta unchanged (D-40, D-41, A-11, A-37, A-56).

- **R-162** When a posting tool receives a `media item` that is a `media id` or a URL under `https://<subdomain>/media/` naming an upload's `media id`, the system shall treat it as that upload (opposite cases: R-165 for outside `https://` URLs; R-179 for `http://` URLs; R-163 and R-164 for unknown, deleted, expired or incomplete uploads). (D-42, A-30)
- **R-163** If a posting tool receives a `media id` (or app `/media/` URL) that matches no stored upload, refers to a deleted upload, refers to an upload whose `received at` is 7 days old or more, or refers to an upload whose `received at` is empty and `link expires at` has passed (even before the hourly cleanup removes it) — or receives any other string that is neither a known `media id` nor an `https://` or `http://` URL — then the system shall refuse the call before calling Meta with "Unknown media `<id>`". (A-30, A-31, A-53, A-60)
- **R-164** If a posting tool receives a `media id` (or app `/media/` URL) whose upload record exists, whose `received at` is empty, and whose `link expires at` has not passed, then the system shall refuse the call before calling Meta with "Media `<id>` has no file yet". (A-30, A-31, A-53)
- **R-165** When a posting tool receives a `media item` that is an `https://` URL outside the app's own `/media/` path, the system shall pass that URL straight to Meta without downloading, hosting or converting it, and return any Meta error as is (opposite cases: R-162, R-179). (D-41, D-44, A-11, A-30)
- **R-179** If a posting tool receives a `media item` that is an `http://` URL, then the system shall refuse the call before calling Meta with "Media URLs must use https://". (A-60)
- **R-166** When `ig_publish` uses an uploaded `image/png` or `image/webp` file, or when `fb_create_post` uses an uploaded `image/webp` file, and `has JPEG copy` is no, the system shall convert the file to JPEG at quality 90 using `sharp`, save it in the state directory as `<media id>.jpg`, set `has JPEG copy` to yes, and give Meta the URL `https://<subdomain>/media/<media id>.jpg` (opposite cases: R-167, R-168, R-178). (D-40, D-42, A-09, A-11, A-37, A-56)
- **R-178** If `sharp` cannot decode an uploaded PNG or WebP file during JPEG conversion, then the system shall refuse the posting tool call before calling Meta with "Could not convert media `<id>` to JPEG", keep no JPEG copy on disk, and leave `has JPEG copy` set to no. (A-56)
- **R-167** While an upload already has `has JPEG copy` set to yes, the system shall reuse `<media id>.jpg` and give Meta `https://<subdomain>/media/<media id>.jpg` without converting again whenever a posting tool needs JPEG (opposite case: R-166). (A-37)
- **R-168** When a posting tool uses an uploaded file that does not need JPEG conversion (`image/jpeg`, `video/mp4` or `video/quicktime` on either platform, or `image/png` on Facebook), the system shall give Meta the original public URL `https://<subdomain>/media/<media id>.<extension>` (opposite case: R-166). (D-38, D-40, D-42, A-37)
- **R-169** The system shall never resize or crop any uploaded image or video. (D-41)
- **R-170** If Meta rejects an image or video for its aspect ratio, dimensions or size, then the system shall return Meta's error (message, code and subcode) to the agent as is. (D-41, A-29)

## Retention and cleanup

Uploaded files count as deleted from the moment they are 7 days old and are removed from disk by the hourly cleanup (D-43, A-53). A cleanup task inside the Bun server runs at start and then every hour to remove expired uploads, expired unused upload links, used or expired passkey links, and ended sessions (A-42).

- **R-171** When the server starts and every hour thereafter, the system shall run the cleanup task (between runs, rows and files remain on disk until the next run or explicit removal, while uploads 7 days old or older and expired unused upload links are already refused per R-161 and R-163). (A-42, A-53)
- **R-172** When the cleanup task runs, the system shall delete every upload whose `received at` is more than 7 days earlier than the current time, removing its database row, `<media id>.<extension>`, and `<media id>.jpg` if present (R-019) (opposite case: uploads whose `received at` is less than 7 days ago are kept and remain served). (D-43, A-37, A-42, A-53)
  Example: an upload with `received at` 2026-12-20 20:12 UTC already counts as deleted to `/media/*` and posting tools from 2026-12-27 20:12 UTC onward (R-161, R-163), and its row and files are deleted by the first cleanup run after 2026-12-27 20:12 UTC.
- **R-173** When the cleanup task runs, the system shall delete every upload record whose `received at` is empty and whose `link expires at` has passed, leaving alone any upload whose file is currently being received by an in-flight PUT (opposite case: unused upload records whose `link expires at` has not passed, or whose file is currently being received, are kept). (D-37, A-42, A-78)
- **R-174** When the cleanup task runs, the system shall delete every passkey link whose `used at` is set or whose `expires at` has passed (opposite case: unused passkey links whose `expires at` has not passed are kept). (D-22, A-42)
- **R-175** When the cleanup task runs, the system shall delete every session whose `expires at` has passed (opposite case: sessions whose `expires at` is in the future are kept). (D-24, A-17, A-42)
