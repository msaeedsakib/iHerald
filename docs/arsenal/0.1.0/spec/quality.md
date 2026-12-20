# Quality and constraints

## Speed and load
- **R-400** The Businesses screen shall check every saved business's Meta token in parallel, waiting at most 10 seconds per business (any check that takes longer counts as "Could not reach Meta"); token checks when adding a business or replacing a token also have a 10-second timeout, and every Graph API call made for an MCP tool has a 30-second timeout counting as "Could not reach Meta". (D-28, A-20, A-48, A-52)
- **R-401** Each business's Pages, Page tokens and linked Instagram accounts shall be cached in memory for 5 minutes (R-020); a tool naming an id not in the cache refreshes every business once before refusing (skipping failing businesses per R-204 and R-206), `list_accounts` always reads `me/accounts` live for every business and refreshes the cache with what it gets, and replacing a token or removing a business drops the whole Page cache for every business immediately while discarding any `me/accounts` answer requested before the drop. (D-01, A-28, A-76, A-79, A-80)
- **R-402** `ig_publish` shall poll each Meta video container every 5 seconds and wait up to 5 minutes for every video in the post to finish processing before publishing or failing. (D-08, A-13, A-36)
- **R-403** The upload endpoint shall accept files up to 300 MB (314,572,800 bytes) and refuse larger bodies with HTTP 413. (D-39, A-39)
- **R-404** An access key's `last used at` timestamp shall be updated at most once a minute per key. (A-46)
- **R-405** The software is sized for one owner, that owner's own businesses and agents, and one Bun process backed by SQLite, with no multi-tenant or horizontal scaling requirement. (D-21, A-02, A-04)

## Availability and recovery
- **R-406** No backups are provided in 0.1.0; if the server's stored data is lost, the owner recovers by registering passkeys again via `bun run passkey-link`, adding each business's Meta token again, and creating new access keys. (D-22, D-25, D-31, A-22)
- **R-407** Because Pages, Instagram accounts, posts, comments and insights live at Meta and are never stored in iHerald (R-020), losing iHerald's database or stopping the server loses no published content or scheduled Facebook posts at Meta. (D-01, A-21, A-22)
- **R-408** The server shall run its cleanup pass immediately on startup as well as every hour so expired uploads, passkey links and ended sessions from any downtime are cleared on restart. (A-42)
- **R-409** The server shall refuse to start when `PUBLIC_URL`, `TOKEN_KEY`, or the required Ferrum port and state directory environment variables are missing or invalid. (A-09, A-45)

## Security and privacy
- **R-410** Dashboard sign-in is passkey-only for one owner with no usernames, emails or passwords; the WebAuthn relying party is the host of `PUBLIC_URL`, and user verification is required. (D-21, A-06, A-44, A-45)
- **R-411** Passkey registration links use 32 random base62 characters, are stored only as SHA-256 hashes (R-011, R-021), work once, and expire after 15 minutes. (D-22, A-41)
- **R-412** Owner sessions last 30 days from sign-in (not from last use), use 32 random base62 characters stored only as SHA-256 hashes (R-012, R-021), and are sent in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; signing out ends only that browser's session. (D-24, A-17, A-41, A-43)
- **R-413** The dashboard's `/api/*` endpoints shall require a live session, answering HTTP 401 `{"error":"unauthenticated"}` without one; for POST, PUT, PATCH and DELETE requests they shall also require JSON and an `Origin` matching `PUBLIC_URL`, answering HTTP 403 `{"error":"invalid origin"}` on mismatch, while GET requests require only the session. (A-43, A-45, A-54)
- **R-414** Meta system user tokens shall be encrypted at rest in SQLite with AES-256-GCM using the 32-byte base64 `TOKEN_KEY` environment variable (R-021); a saved token is never shown again, with only its last 4 characters displayed on the dashboard. (D-27, A-07, A-45)
- **R-415** Agent access keys are `ihk_` followed by 28 random base62 characters, are shown once at creation, and are stored only as SHA-256 hashes (R-014, R-021); `/mcp` requires `Authorization: Bearer <key>` and refuses missing, unknown or revoked keys arriving afterwards with HTTP 401 and `{"error":"invalid access key"}` while allowing already-running tool calls to finish. (D-30, D-31, A-07, A-41, A-46, A-79)
- **R-416** One-time upload links use 32 random base62 characters stored only as SHA-256 hashes (R-015, R-021) and expire after 15 minutes (checked when a PUT starts, allowing an in-flight PUT to finish and leaving it alone during cleanup); uploaded files at `/media/<id>.<ext>` use unguessable 22-character base62 media ids, are served without sign-in to GET and HEAD requests with `X-Content-Type-Options: nosniff`, answer HTTP 404 from the moment they are 7 days old (even before hourly cleanup), and are deleted from disk by the hourly cleanup. (D-37, D-42, D-43, A-40, A-41, A-53, A-61, A-78)
- **R-417** No screen lists or removes registered passkeys in 0.1.0, and no OAuth is offered. (D-30, A-16)

## Devices and browsers
- **R-418** The dashboard is designed for desktop browser windows with WebAuthn passkey support; on a phone it works but is not laid out for mobile screens. (D-21, A-06, A-23)

## Language, dates and money
- **R-419** Stored timestamps in SQLite are in UTC (R-010 to R-015); dashboard dates are shown in the browser's time zone as "20 Dec" (with the year when it is not the current one), and "Last used" is relative ("4 minutes ago", "Never"). (D-31, A-24)
- **R-420** Schedule times sent to `fb_create_post` must be ISO 8601 with a UTC offset or `Z`, between 10 minutes and 30 days ahead; values without an offset or outside that window are refused before Meta is called. (D-04, A-32)
- **R-421** The software handles no money or currency amounts in 0.1.0 (ads are out of scope). (D-16)

## Accessibility
none — one owner (D-21)

## Stack and constraints
- **R-422** One Bun process (`Bun.serve`) shall serve the dashboard, `/mcp`, `/upload/*` and `/media/*`. (A-02)
- **R-423** The dashboard shall be built with React and Tailwind, bundled by Vite into static files served by Bun, using Schibsted Grotesk for all text and IBM Plex Mono only for URLs, keys and ids. (A-01, A-03)
- **R-424** Persistent state (passkeys, passkey links, sessions, businesses, access keys and uploads) shall be stored in SQLite via `bun:sqlite` and Drizzle, with Meta tokens encrypted via `TOKEN_KEY` and access keys stored only as hashes, requiring no external database server. (A-04, A-07)
- **R-425** The `/mcp` server shall use the official `@modelcontextprotocol/typescript-sdk` with its stateless Streamable HTTP transport. (A-05)
- **R-426** Passkey registration and authentication shall use `@simplewebauthn/server` on the server and `@simplewebauthn/browser` in the dashboard. (A-06)
- **R-427** Calls to Meta's Graph API `v27.0` (`https://graph.facebook.com/v27.0/...`) shall be made with plain `fetch` and no Meta SDK, with a 30-second timeout for MCP tool calls and a 10-second timeout for dashboard token checks. (A-08, A-48, A-52)
- **R-428** The app shall be deployed on Ferrum on the owner's VPS following the `ferrum-app` skill, with the SQLite database and media files in Ferrum's writable state directory and the subdomain chosen at deploy time via `PUBLIC_URL` (`iherald.irixsoft.com` is a mockup placeholder only). (D-45, A-09, A-45)
- **R-429** Automated tests shall use `bun test` focused on Graph API request building, the upload flow and auth checks, with Meta mocked and no live Meta calls. (A-10)
- **R-430** Meta API behaviours that documentation could not settle — Page video posting by `file_url`, deleting a Page post through the API (`DELETE /{post-id}`), whether hidden Facebook comments are listed with a readable `is_hidden`, and the default insight metric lists of A-14 — shall be tried against the live API in the first build plan that needs them; where the live API disagrees with this spec, the spec shall be amended. (A-14, A-68)
- **R-431** The state directory shall be read from `STATE_DIR` (declared in `ferrum.toml` with default `{{shared}}/state`) and the listening port from Ferrum's `PORT` and `HOST`; the app shall answer `/healthz` without database work, and `ferrum.toml` shall set `upload_limit = "300M"`. (A-84)
