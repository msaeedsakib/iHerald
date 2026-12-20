# Interfaces

This section specifies the dashboard screens, the CLI command output, the `/mcp` endpoint and its twelve tools, and the outside systems iHerald talks to.

## Screens

All dashboard screens share the Heraldic palette, typography and date formatting below (R-300 to R-302). Mockup reference: `ui-palettes.html` option A for the pill sidebar and Businesses layout; `ui-draft.html` (recoloured to D-34) for Sign in, the empty Businesses state, Add business and Key created dialogs.

- **R-300** Dashboard palette and typography: every screen uses Palette A "Heraldic" — page background `#EEF0F3`, panels `#FFFFFF`, text and sidebar pill `#1C1F26`, primary buttons, links and active navigation `#2A4B9B`, the iHerald logo `assets/iherald.svg` (also the favicon), ok `#2F7D55`, error and danger `#B3322F`, muted text `#5B6271`, rules `#DADEE5` — set in Schibsted Grotesk for all text and IBM Plex Mono only for URLs, keys, token endings, command snippets and ids. (D-19, D-34, A-01)
- **R-301** Business heraldic shields: each business is shown with a small heraldic shield carrying the first letter of its name in upper case, coloured automatically using position `(id - 1) mod 5` (counting from 0) of azure `#2A4B9B`, vert `#2F7D55`, purpure `#6B3F8F`, tenné `#A35A1F`, sable `#1C1F26`, so removing a business never changes another's colour; the colour cannot be changed, and the shield is the dashboard's only decorative element. (D-36, A-19, A-58)
- **R-302** Dashboard dates: dates are shown in the browser's time zone as `20 Dec`, adding the year when it is not the current year; `Last used` is shown as a relative time (`4 minutes ago`) or `Never` when unused. (A-24)

- **R-303** Screen "Sign in": the entry screen shown when the browser has no active session or when any dashboard request answers HTTP 401 (R-315). (D-21, D-22, D-34, A-01, A-25, A-82)
  - Shows: wordmark with the iHerald logo and `iHerald`, copy `Sign in to manage your businesses and agent keys.`, primary button `Sign in with passkey`, and hint `No passkey on this device? Run bun run passkey-link on the server and open the link it prints.` (`bun run passkey-link` in IBM Plex Mono).
  - Actions: click `Sign in with passkey` to verify a passkey via WebAuthn and open Businesses on success.
  - When empty: not applicable — static sign-in screen.
  - When it fails to load: if WebAuthn sign-in is cancelled, rejected or fails to reach the server, stays on Sign in and shows `Sign-in failed or was cancelled. Try again.` (A-25).

- **R-304** Screen "Register passkey": opened from the one-time passkey link printed by `bun run passkey-link`. (D-22, D-23, A-15, A-25, A-82)
  - Shows: wordmark with the iHerald logo and `iHerald`, heading `Register a passkey`, copy `Create a passkey on this device to sign in to iHerald.`, and primary button `Register passkey` (A-25). When the link has expired or was already used, shows `This link has expired or was already used. Run bun run passkey-link on the server for a new one.` (`bun run passkey-link` in IBM Plex Mono) and a link `Back to sign in`, with no registration button (A-15, A-25).
  - Actions: click `Register passkey` to create a passkey via WebAuthn, save it, sign that browser in (A-15) and open Businesses; on the expired/used state, click `Back to sign in` to open Sign in.
  - When empty: not applicable — always shows either the valid registration prompt or the expired/used state.
  - When it fails to load: if `Register passkey` is clicked after the link has expired or been used, switches to the expired/used state showing `This link has expired or was already used. Run bun run passkey-link on the server for a new one.` and `Back to sign in` (A-15, A-82); otherwise, if checking the link or registering the passkey fails or is cancelled, stays on Register passkey and shows `Could not register passkey. Try again.` (A-25).

- **R-305** Layout "Pill sidebar": the signed-in shell shared by Businesses and Agent keys. (D-34, D-35, A-17, A-25, A-82)
  - Shows: floating `#1C1F26` pill-shaped sidebar on the left containing, from top to bottom, the iHerald logo, `Businesses` icon button, `Agent keys` icon button, a spacer, and `Sign out` icon button (active item highlighted with `#2A4B9B` fill and `#FFFFFF` icon); the active screen fills all remaining space on `#EEF0F3`.
  - Actions: select `Businesses` to open Businesses; select `Agent keys` to open Agent keys; select `Sign out` to end only this browser's session (A-17) and open Sign in.
  - When empty: not applicable — navigation items are fixed.
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); otherwise, if sign-out fails to reach the server, keeps the current screen and shows `Could not sign out. Try again.` (A-25).

- **R-306** Screen "Businesses": lists every saved business in the order added, its live Meta token status and its live Pages and linked Instagram accounts; checks every token with Meta in parallel (10 seconds at most each) each time the screen opens. (D-27, D-28, D-29, D-34, D-35, D-36, A-19, A-20, A-25, A-48, A-82)
  - Shows: heading `Businesses` and top-right primary button `Add business`; inside a `#FFFFFF` panel, one row per business with its heraldic shield (R-301), business name, live token status, row actions (`Rename`, `Replace token`, and danger `#B3322F` `Remove`) and its Pages list. Status shows `#2F7D55` dot + `Token works · ends <last 4>` (last 4 in IBM Plex Mono) when Meta accepts the token; `#B3322F` dot + `Meta rejected the token: <Meta's message>` with no Pages when Meta rejects it (A-20); or `#B3322F` dot + `Could not reach Meta` with no Pages when Meta is unreachable or times out after 10 seconds (A-20, A-48). Under a working business, each Page row shows the Page name followed in `#5B6271` by `Instagram @<username>` when linked or `No Instagram linked` when unlinked; if a working token reaches no Pages, shows `No Pages found for this token` (A-20).
  - Actions: click `Add business` (opens R-307); click `Rename` (opens R-308); click `Replace token` (opens R-309); click `Remove` (opens R-310).
  - When empty: panel shows `No businesses yet. Add one with a system user token from Meta Business settings, and its Pages and Instagram accounts will appear here.` and primary button `Add business`.
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); otherwise, if loading the businesses list from the server fails, shows `Could not load businesses.` with a `Retry` action (A-25); per-business Meta failures show `Could not reach Meta` and no Pages (A-20).

- **R-307** Screen "Add business dialog": modal dialog to add a business with its name and Meta system user token. (D-25, D-26, D-47, A-18, A-20, A-25, A-48, A-51, A-52, A-82)
  - Shows: heading `Add business`, field `Name` (1 to 60 characters, unique ignoring case), field `System user token` (IBM Plex Mono input) with hint `Business settings › Users › System users › Generate token.`, buttons `Cancel` and primary `Check and save`, and inline status banner: on Meta rejection, `#B3322F` error banner `Meta rejected this token: <Meta's message>. Generate a new one and paste it again.`; on duplicate token, `This token is already saved as <name>` (A-51); on duplicate name, `A business named <name> already exists.` (A-25); on acceptance, `#2F7D55` banner `Token works. Found <n> Page(s): <Page names and Instagram accounts>.` (a token Meta accepts that reaches no Page is still saved and shows `No Pages found for this token` on Businesses, A-20).
  - Actions: enter name and token and click `Check and save` to verify the token with Meta `me/accounts` (10-second timeout, A-48, A-52), save the business on success and update Businesses; click `Cancel` to close without saving. After a successful save the dialog stays open showing the `#2F7D55` acceptance banner (or `Token works. No Pages found for this token.` when Meta reports no Page, A-25), `Check and save` and `Cancel` give way to one primary `Done` button, and `Done` closes the dialog (D-47).
  - When empty: if `Name` is empty or longer than 60 characters, or `System user token` is empty, refuses saving and shows `Enter a business name (up to 60 characters) and a system user token.` (A-25).
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); if Meta cannot be reached or the 10-second check times out, saves nothing, keeps the dialog open and shows `Could not reach Meta` (A-48, A-52).

- **R-308** Screen "Rename dialog": modal dialog to rename a business without changing its token or shield colour. (D-29, A-18, A-19, A-25, A-82)
  - Shows: heading `Rename business`, field `Name` prefilled with the current name (1 to 60 characters, unique ignoring case), buttons `Cancel` and primary `Save` (A-25).
  - Actions: change the name and click `Save` to update the business name (and its shield's upper-case initial while keeping its assigned shield colour, R-301) and close; click `Cancel` to close without changes.
  - When empty: if `Name` is empty or longer than 60 characters, refuses saving and shows `Enter a name up to 60 characters.` (A-25); if another business already uses that name ignoring case, shows `A business named <name> already exists.` (A-25).
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); otherwise, if saving fails to reach the server, keeps the dialog open and shows `Could not save the new name. Try again.` (A-25).

- **R-309** Screen "Replace token dialog": modal dialog to replace a business's Meta system user token. (D-26, D-27, D-29, A-20, A-25, A-48, A-51, A-52, A-57, A-79, A-82)
  - Shows: heading `Replace token`, copy `Replace the system user token for <business name> (currently ends <last 4>).` (last 4 in IBM Plex Mono, A-25), field `System user token` (IBM Plex Mono input) with hint `Business settings › Users › System users › Generate token.`, buttons `Cancel` and primary `Check and save` (A-25).
  - Actions: paste a token (including the business's own current token, which is allowed and checked with Meta like any other, A-57) and click `Check and save` to check it against Meta `me/accounts` (10-second timeout, A-48, A-52), replace the saved token (even if Meta accepts it with no Pages, A-20), drop the whole Page cache for every business (R-207) and refresh Businesses; click `Cancel` to close without changes.
  - When empty: if `System user token` is empty, refuses saving and shows `Paste a system user token.` (A-25).
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); if Meta rejects the token, keeps the existing token and shows `Meta rejected this token: <Meta's message>. Generate a new one and paste it again.`; if the token is already saved on another business, keeps the existing token and shows `This token is already saved as <name>` (A-51, A-57); if Meta cannot be reached or the 10-second check times out, keeps the existing token and shows `Could not reach Meta` (A-48, A-52).

- **R-310** Screen "Remove business confirmation": modal confirmation before removing a business. (D-29, A-21, A-25, A-79, A-82)
  - Shows: heading `Remove <business name>?`, copy `This removes the business and its token from iHerald. Nothing changes at Meta, and scheduled posts still go out.`, buttons `Cancel` and danger `#B3322F` `Remove` (A-21, A-25).
  - Actions: click `Remove` to delete the business and its encrypted token, drop the whole Page cache for every business (R-018, R-207; already-running tool calls finish with the token they resolved, R-182) and return to Businesses; click `Cancel` to close without removing.
  - When empty: not applicable — always opened for one chosen business.
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); otherwise, if removing fails to reach the server, keeps the dialog open and shows `Could not remove business. Try again.` (A-25).

- **R-311** Screen "Agent keys": shows the MCP endpoint address and all active agent access keys in the order they were created (ascending `created at`). (D-30, D-31, D-32, D-34, D-35, A-01, A-24, A-25, A-46, A-47, A-59, A-82)
  - Shows: heading `Agent keys`, top-right primary button `Create key`, lede `Agents use this address with an access key.`, and a `#FFFFFF` panel whose top row displays `https://<subdomain>/mcp` in IBM Plex Mono with a `Copy` button; below it, a table with columns `Key`, `Created`, `Last used` and a trailing action column showing `Revoke` in `#B3322F` on every row. `Created` and `Last used` follow R-302 (`20 Dec`; `4 minutes ago` or `Never`).
  - Actions: click `Copy` to copy `https://<subdomain>/mcp` to the clipboard (briefly showing `Copied`, A-25); click `Create key` (opens R-312); click `Revoke` on a key row (opens R-314).
  - When empty: keeps the MCP endpoint row with `Copy`, and below it shows `No agent keys yet. Create a key to connect Claude Code, T3 or another MCP client.` with button `Create key` (A-25).
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); otherwise, shows `Could not load agent keys.` with a `Retry` action (A-25).

- **R-312** Screen "Create key dialog": modal dialog to create a named access key. (D-31, A-25, A-47, A-82)
  - Shows: heading `Create key`, field `Name` (1 to 60 characters; duplicate names allowed, placeholder `Claude Code on MacBook`), buttons `Cancel` and primary `Create key` (A-25, A-47).
  - Actions: enter a name and click `Create key` to create the access key (R-014) and open Key created dialog (R-313); click `Cancel` to close without creating a key.
  - When empty: if `Name` is empty or longer than 60 characters, refuses creation and shows `Enter a name up to 60 characters.` (A-25).
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); otherwise, if creating the key fails to reach the server, keeps the dialog open and shows `Could not create key. Try again.` (A-25).

- **R-313** Screen "Key created dialog": modal dialog showing a newly created access key once. (D-30, D-31, A-01, A-25, A-41)
  - Shows: heading `Key created`, hint `Copy it now. It won't be shown again.`, IBM Plex Mono block holding the full raw key (`ihk_` followed by 28 base62 characters) with a `Copy` button (A-25), label `Add it to Claude Code`, IBM Plex Mono block holding the command snippet with the full key: `claude mcp add --transport http iherald https://<subdomain>/mcp --header "Authorization: Bearer <key>"` with a `Copy` button (A-25), and primary button `Done`.
  - Actions: copy the raw key; copy the Claude Code command snippet; click `Done` to close the dialog and return to Agent keys, after which the raw key is never shown again.
  - When empty: not applicable — always opened immediately after creating one key.
  - When it fails to load: not applicable — displays the key returned when created; if clipboard copy fails, the text remains selectable for manual copying (A-25).

- **R-314** Screen "Revoke key confirmation": modal confirmation before revoking an access key. (D-31, A-21, A-25, A-79, A-82)
  - Shows: heading `Revoke <key name>?`, copy `Agents using this key will lose access immediately. Revoked keys disappear from the list.`, buttons `Cancel` and danger `#B3322F` `Revoke` (A-21, A-25).
  - Actions: click `Revoke` to delete the key, remove it from Agent keys (A-21) so `/mcp` requests arriving afterwards are refused while already-running tool calls finish (R-182), and close; click `Cancel` to close without revoking.
  - When empty: not applicable — always opened for one chosen key.
  - When it fails to load: on HTTP 401, goes to Sign in (R-315); otherwise, if revoking fails to reach the server, keeps the dialog open and shows `Could not revoke key. Try again.` (A-25).

- **R-315** Dashboard HTTP 401 handling: when any dashboard request to the server answers HTTP 401, the dashboard goes to the Sign in screen (R-303). (A-82)

- **R-316** While the Businesses screen waits for its Meta token checks (R-117), the panel shows static muted (`#5B6271`) text `Checking tokens with Meta…` with no spinner until every check has come back, and then shows every business row at once. (D-48)
- **R-317** The Add business acceptance banner (R-307) lists each Page Meta found as its name followed by `(Instagram @<username>)` when linked or `(No Instagram linked)` when not, separated by commas. (D-49)
  Example: `Token works. Found 2 Page(s): Irixsoft (Instagram @irixsoft), KampusOne (No Instagram linked).`

## Command output

- **R-330** Output of `bun run passkey-link` on stdout: creates a one-time passkey link valid for 15 minutes (R-011) and prints the registration URL built from `PUBLIC_URL` on the first line and the expiry notice on the second. (D-22, D-23, D-45, A-41, A-45, A-65)

  ```
  {{passkey_url}}
  Expires in 15 minutes (works once).
  ```

  Placeholder: `passkey_url` is `https://<subdomain>/passkey/<token>` where `<token>` is the 32-character base62 passkey link token; opening it in a browser displays Register passkey (R-304).

- **R-331** Error output of `bun run passkey-link` on stderr: if `PUBLIC_URL` or the state directory is missing, prints an error naming the missing environment variable to stderr, creates no passkey link and exits with a non-zero status. (A-45)

## MCP tools

- **R-340** Endpoint `https://<subdomain>/mcp`: serves MCP over Streamable HTTP (stateless) using `@modelcontextprotocol/typescript-sdk`, authenticates every request with `Authorization: Bearer <key>` (no OAuth), allows every valid access key to reach every business, updates the key's `last used at` at most once a minute, and rejects missing, unknown or revoked keys with HTTP 401 and body `{"error":"invalid access key"}`. (D-30, D-32, A-05, A-46)

- **R-354** Tool JSON keys and result shapes: all tool arguments and results use snake_case JSON keys (`page_id`, `instagram_account_id`, `post_id`, `media_id`, `comment_id`, `file_name`, `type`, `media`, `message`, `link`, `caption`, `schedule_time`, `metrics`, `since`, `until`, `limit`, `after`); list tools (`fb_list_posts`, `ig_list_media`, `list_comments`) return Meta's own fields for each item (id, text, times, permalink, media type, hidden, replies) under the names Meta uses; write tools that receive nothing else back from Meta (`fb_update_post`, `fb_delete_post`, `moderate_comment`) return `{"id": ..., "ok": true}`. (A-50, A-64)

- **R-341** Tool `list_accounts`: always reads `me/accounts` live for every saved business and refreshes the cache with what it gets (R-210), returning JSON listing every saved business in the order added with its Pages (Meta Page id and name) and each Page's linked Instagram account (Instagram user id and `@username`, or none when unlinked); a business whose token Meta rejects or that Meta does not answer (including 30-second timeout) carries `Meta rejected the token: <message>` or `Could not reach Meta` and an empty Page list while the other businesses are returned normally. (D-02, A-48, A-50, A-52, A-62, A-80)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| none | this tool takes no arguments | no | none | none |

- **R-342** Tool `create_upload`: returns JSON with the one-time upload URL (`https://<subdomain>/upload/<token>`, valid for 15 minutes), `media_id`, the public URL (`https://<subdomain>/media/<media_id>.<ext>`), `file_name` and the link expiry time as `expires_at` (ISO 8601, UTC). (D-03, D-37, D-38, D-42, A-38, A-39, A-50, A-64, A-69)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `file_name` | original file name, kept only to show back to the agent | yes | 1 to 255 characters | `launch-poster.png` |
| `type` | declared MIME type of the file to upload | yes | `image/jpeg`, `image/png`, `image/webp`, `video/mp4`, `video/quicktime` | `image/png` |

- **R-343** Tool `fb_create_post`: publishes or schedules a Facebook Page post (uploading both single-image and multi-image photos unpublished and attaching them to a feed post, so every text, link and image post is a feed post with a `message` and a Page post id) and returns JSON with the created Page post id (or video id for `video`) and, when scheduled, the publish time. (D-04, D-44, A-12, A-26, A-30, A-32, A-35, A-50, A-64, A-66, A-81)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | target Facebook Page's Meta Page id from `list_accounts` | yes | Meta Page id | `102938475610293` |
| `kind` | kind of Facebook post to create | yes | `text`, `link`, `images`, `video` | `images` |
| `message` | post text (sent to Meta as `message` on feed posts — `text`, `link` and single- or multi-image posts — and `description` on a video) | yes for `text`; no for `link`, `images`, `video` | free text | `New launch is live.` |
| `link` | URL for a link post | yes for `link`; not allowed for other kinds | public URL | `https://irixsoft.com/launch` |
| `media` | media items for an image or video post | yes for `images` (one or more) and `video` (exactly one); not allowed for `text` or `link` | list of upload media ids or public `https://` URLs | `["4kQ9sV2mXr7Lp0bTz8NcYw"]` |
| `schedule_time` | when Meta should publish the post (sent to Meta as a Unix timestamp) | no | ISO 8601 with UTC offset or `Z`, 10 minutes to 30 days ahead | `2026-12-25T09:00:00Z` |

- **R-344** Tool `fb_list_posts`: returns JSON with two lists — every scheduled post of the Page, and published posts from `/{page-id}/published_posts` (25 by default, up to 100), each item using Meta's own field names — plus Meta's paging cursor when more published posts exist. (D-05, A-26, A-33, A-34, A-50, A-64)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | target Facebook Page's Meta Page id from `list_accounts` | yes | Meta Page id | `102938475610293` |
| `limit` | maximum number of published posts to return | no | whole number, 1 to 100 (default 25) | `25` |
| `after` | Meta paging cursor for the next page of published posts | no | cursor string from Meta | `QVFIUm9w…` |

- **R-345** Tool `fb_update_post`: reads the object's type first (`GET /{id}?metadata=1`), updates `description` for a video or `message` for anything else (Meta allows this only for posts made by this app), and returns `{"id": <post_id>, "ok": true}`. (D-06, A-26, A-50, A-64, A-66, A-81)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | owning Facebook Page's Meta Page id from `list_accounts` | yes | Meta Page id | `102938475610293` |
| `post_id` | Facebook post id or video id to edit | yes | Meta post id or video id | `102938475610293_987654321` |
| `message` | replacement post text (`description` for a video, `message` for anything else) | yes | non-empty free text | `Updated launch details.` |

- **R-346** Tool `fb_delete_post`: deletes a Facebook Page post and returns `{"id": <post_id>, "ok": true}`. (D-07, A-26, A-50, A-64)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | owning Facebook Page's Meta Page id from `list_accounts` | yes | Meta Page id | `102938475610293` |
| `post_id` | Facebook post id to delete | yes | Meta post id | `102938475610293_987654321` |

- **R-347** Tool `ig_publish`: publishes an Instagram image, carousel, reel or story using the Page token of the linked Page (detecting image vs video for outside URLs in `carousel` or `story` via `HEAD` `Content-Type` then URL extension; creating carousel video children with `media_type=VIDEO` and `is_carousel_item=true`; polling `status_code` and `status` every 5 seconds for up to 5 minutes), reads the new media's permalink after `media_publish` succeeds, and returns JSON with the Instagram `media_id` and its `permalink` (or `permalink: null` if the permalink read fails, since the post is already live). (D-08, D-44, A-12, A-13, A-26, A-30, A-36, A-50, A-63, A-64, A-67, A-70, A-72)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `instagram_account_id` | target Instagram user id from `list_accounts` | yes | Meta Instagram user id | `17841400123456789` |
| `type` | kind of Instagram post to publish | yes | `image`, `carousel`, `reel`, `story` | `carousel` |
| `media` | media items to publish | yes | list of upload media ids or public `https://` URLs: 1 image (`image`), 2 to 20 images or videos (`carousel`), 1 video (`reel`), 1 image or video (`story`) | `["4kQ9sV2mXr7Lp0bTz8NcYw", "https://example.com/photo.jpg"]` |
| `caption` | post caption | no for `image`, `carousel`, `reel`; not allowed for `story` | free text | `Behind the scenes.` |

- **R-348** Tool `ig_list_media`: returns JSON with recent Instagram posts (25 by default, up to 100) using Meta's own field names plus Meta's paging cursor when more posts exist, using the linked Page's Page token. (D-09, A-26, A-33, A-50, A-64, A-70)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `instagram_account_id` | target Instagram user id from `list_accounts` | yes | Meta Instagram user id | `17841400123456789` |
| `limit` | maximum number of Instagram posts to return | no | whole number, 1 to 100 (default 25) | `25` |
| `after` | Meta paging cursor for the next page | no | cursor string from Meta | `QVFIUm9w…` |

- **R-349** Tool `list_comments`: takes exactly one of `page_id` and `instagram_account_id` (both or neither refused with `Give exactly one of page_id and instagram_account_id`), uses the Page token (of the Page, or of the linked Page for Instagram), and returns JSON with top-level comments on a Page post or Instagram post (25 by default, up to 100 for a Facebook Page post or up to 50 for an Instagram post) using Meta's own field names, each with its replies and with hidden comments included and marked hidden, plus Meta's paging cursor when more comments exist. (D-10, A-26, A-33, A-49, A-50, A-64, A-70, A-77)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | owning Meta Page id from `list_accounts` (for a Facebook Page post) | yes for Facebook; omit for Instagram (give exactly one of `page_id` and `instagram_account_id`) | Meta Page id | `102938475610293` |
| `instagram_account_id` | owning Instagram user id from `list_accounts` (for an Instagram post) | yes for Instagram; omit for Facebook (give exactly one of `page_id` and `instagram_account_id`) | Meta Instagram user id | `17841400123456789` |
| `post_id` | Facebook post id or Instagram media id whose comments to read | yes | Meta post id or Instagram media id | `17901234567890123` |
| `limit` | maximum number of top-level comments to return | no | whole number, 1 to 100 for Facebook or 1 to 50 for Instagram (default 25) | `25` |
| `after` | Meta paging cursor for the next page of top-level comments | no | cursor string from Meta | `QVFIUm9w…` |

- **R-350** Tool `reply_comment`: takes exactly one of `page_id` and `instagram_account_id` (both or neither refused with `Give exactly one of page_id and instagram_account_id`), uses the Page token (of the Page, or of the linked Page for Instagram), posts a reply to a comment as the Page or Instagram account, and returns JSON with the reply result from Meta. (D-11, A-26, A-50, A-64, A-70, A-77)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | owning Meta Page id from `list_accounts` (for a Facebook comment) | yes for Facebook; omit for Instagram (give exactly one of `page_id` and `instagram_account_id`) | Meta Page id | `102938475610293` |
| `instagram_account_id` | owning Instagram user id from `list_accounts` (for an Instagram comment) | yes for Instagram; omit for Facebook (give exactly one of `page_id` and `instagram_account_id`) | Meta Instagram user id | `17841400123456789` |
| `comment_id` | comment id to reply to | yes | Meta comment id | `987654321_123456789` |
| `message` | reply text posted as the Page or Instagram account | yes | non-empty free text | `Thanks for reaching out!` |

- **R-351** Tool `moderate_comment`: takes exactly one of `page_id` and `instagram_account_id` (both or neither refused with `Give exactly one of page_id and instagram_account_id`), uses the Page token (of the Page, or of the linked Page for Instagram), hides, unhides or deletes a comment, and returns `{"id": <comment_id>, "ok": true}`. (D-12, A-26, A-50, A-64, A-70, A-77)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | owning Meta Page id from `list_accounts` (for a Facebook comment) | yes for Facebook; omit for Instagram (give exactly one of `page_id` and `instagram_account_id`) | Meta Page id | `102938475610293` |
| `instagram_account_id` | owning Instagram user id from `list_accounts` (for an Instagram comment) | yes for Instagram; omit for Facebook (give exactly one of `page_id` and `instagram_account_id`) | Meta Instagram user id | `17841400123456789` |
| `comment_id` | comment id to moderate | yes | Meta comment id | `987654321_123456789` |
| `action` | moderation action to apply | yes | `hide`, `unhide`, `delete` | `hide` |

- **R-352** Tool `get_insights`: takes exactly one of `page_id` and `instagram_account_id` (both or neither refused with `Give exactly one of page_id and instagram_account_id`), uses the Page token (of the Page, or of the linked Page for Instagram), and returns JSON with the insight numbers as Meta gives them — without `metrics` on an Instagram post, first reading `media_product_type` (`STORY` gets story defaults, anything else feed/reel defaults); for an Instagram account, requesting `follower_count` as `time_series` by day and every other metric (`reach` included) as `total_value` over the range (for both defaults and a given `metrics` list) and returning one JSON object keyed by metric name, each holding what Meta returned for it; treating insight days as UTC days with both `since` and `until` included (sent to Meta as 00:00 UTC of `since` and 00:00 UTC of the day after `until`), and defaulting to the 28 full UTC days before today. (D-13, A-14, A-26, A-50, A-64, A-70, A-73, A-74, A-75, A-77)

| Argument | Meaning | Required | Values | Example |
|----------|---------|----------|--------|---------|
| `page_id` | target Meta Page id from `list_accounts` (or owning Page when `post_id` is a Facebook post) | yes for Page or Facebook post; omit for Instagram (give exactly one of `page_id` and `instagram_account_id`) | Meta Page id | `102938475610293` |
| `instagram_account_id` | target Instagram user id from `list_accounts` (or owning account when `post_id` is an Instagram post) | yes for Instagram account or Instagram post; omit for Facebook (give exactly one of `page_id` and `instagram_account_id`) | Meta Instagram user id | `17841400123456789` |
| `post_id` | Facebook post id or Instagram media id to inspect instead of the account itself (lifetime totals only; takes no date range) | no | Meta post id or Instagram media id | `102938475610293_987654321` |
| `metrics` | Meta metric names to request; omits to use the target's default metrics (R-260) | no | non-empty list of Meta metric names | `["page_media_view", "page_post_engagements"]` |
| `since` | first UTC day of the inclusive date range (Page or Instagram account only; omits for the default 28 full UTC days before today; refused when `post_id` is given) | no | `YYYY-MM-DD`, inclusive span counting both ends at most 90 days for a Page or 30 days for an Instagram account | `2026-11-21` |
| `until` | last UTC day of the inclusive date range (Page or Instagram account only; omits for the end of the default 28 full UTC days before today; refused when `post_id` is given) | no | `YYYY-MM-DD`, not before `since` and inclusive span counting both ends at most 90 days for a Page or 30 days for an Instagram account | `2026-12-20` |

- **R-353** Tool errors across all twelve tools: Meta errors are returned as MCP tool errors carrying Meta's message, code and subcode unchanged (except `list_accounts` per R-265, skipped `me/accounts` failures during id resolution when another business reaches the id per R-204 and R-206, and `ig_publish`'s post-publish permalink read per R-249); unreachable Meta or a 30-second Graph API timeout returns `Could not reach Meta` (with the same exceptions); an unreached Page or Instagram account id returns `No business reaches <id>` only when every business answered `me/accounts` without failure, and otherwise returns the failure of the first failing business in the order added (Meta's error or `Could not reach Meta`); calling `list_comments`, `reply_comment`, `moderate_comment` or `get_insights` with both or neither of `page_id` and `instagram_account_id` returns `Give exactly one of page_id and instagram_account_id`; an `http://` media URL returns `Media URLs must use https://`; an unknown, deleted, 7-day-old-or-older, or expired-unused upload — or any other string that is neither a known media id nor an `https://` URL — returns `Unknown media <id>`; an upload whose file has not arrived while its link is still active returns `Media <id> has no file yet`; an undecodable PNG or WebP upload returns `Could not convert media <id> to JPEG`; an outside URL in an Instagram carousel or story whose media kind cannot be determined returns `Cannot tell whether <url> is an image or a video`. (D-41, A-28, A-29, A-31, A-52, A-53, A-56, A-60, A-62, A-63, A-72, A-76, A-77)

- **R-355** Tool result keys the tool tables leave open: `create_upload` returns the one-time upload URL as `upload_url` and the public URL as `url`; `fb_create_post` returns `{"id": <post or video id>}` plus `schedule_time` (ISO 8601, UTC) when scheduled; `fb_list_posts` returns lists `scheduled` and `published`, `ig_list_media` a list `media`, and `list_comments` a list `comments`, each with `after` holding Meta's next-page cursor only when more items exist; `list_accounts` returns `businesses`, each with `name`, `pages` (each with `id`, `name`, and `instagram` as `{"id": ..., "username": ...}` or `null`) and `error` only when that business failed. (A-85)

## Outside systems

- **R-360** The software talks to these outside systems. (D-01, D-21, D-22, D-26, D-28, D-42, A-06, A-08, A-20, A-29, A-40, A-44, A-48, A-52, A-53, A-61, A-63, A-70)

| System | What is sent | What comes back | When it fails |
|--------|--------------|-----------------|---------------|
| Meta Graph API v27.0 (`https://graph.facebook.com/v27.0`) | HTTPS `fetch` requests carrying a business system user token for `me/accounts` and dashboard token checks, and the derived Page token (of the Page, or of the Page an Instagram account is linked to) for every Page and Instagram call (publishing, video container status polling, post and comment listing, comment replies and moderation, and insights; 30-second timeout for MCP tools, 10-second timeout for dashboard token checks) | JSON payloads (Pages, linked Instagram accounts, post and media ids, permalinks, comments, insight numbers, paging cursors) or Meta error objects (message, code, subcode) | MCP tools return Meta's message, code and subcode unchanged or `Could not reach Meta` (R-208, R-209; per-business in `list_accounts`, R-265; skipped during id resolution if another business reaches the id, R-204, R-206; `permalink: null` on `ig_publish` permalink read failure, R-249); dashboard Add/Replace token dialogs save nothing (keep the old token) and show Meta's error or `Could not reach Meta`, and Businesses shows `Meta rejected the token: <Meta's message>` or `Could not reach Meta` (after 10 seconds) with no Pages (R-306, R-307, R-309) |
| Meta fetching `/media` URLs (`https://<subdomain>/media/<media id>.<ext>`) | iHerald hands Meta the public `/media/` URL (or `/media/<id>.jpg` JPEG copy) in posting requests; Meta sends unauthenticated HTTP GET, HEAD and Range requests to `/media/*` | File bytes (or headers only for HEAD) with the declared Content-Type, `X-Content-Type-Options: nosniff` and HTTP Range support; HTTP 404 for unknown, not-yet-received, 7-day-old-or-older or deleted files | Meta rejects the post or fails video processing and returns a Meta error, which the posting tool returns unchanged to the agent (R-208, R-247) |
| Outside media hosts (for `ig_publish` carousel and story URLs) | HTTPS `HEAD` request to read `Content-Type` | `Content-Type` header (`image/*` or `video/*`) | falls back to the URL's extension (`.jpg`, `.jpeg`, `.png`, `.webp`, `.mp4`, `.mov`); if neither tells, refuses `ig_publish` with `Cannot tell whether <url> is an image or a video` (R-266, R-267) |
| Browser WebAuthn (`@simplewebauthn/browser` and `@simplewebauthn/server`) | Registration or sign-in challenge bound to the `PUBLIC_URL` host with user verification required | Signed WebAuthn attestation (credential id, COSE public key, sign count, transports) on registration, or signed assertion on sign-in | Registration or sign-in is rejected, no passkey or session is stored, and the screen stays put showing an error so the owner can try again (R-303, R-304) |
