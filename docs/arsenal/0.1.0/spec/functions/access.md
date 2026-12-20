# Functions — Access, Businesses and Agent Keys

This file covers owner sign-in by passkey, sessions and sign-out, managing businesses and their Meta tokens on the dashboard, resolving Meta Pages and Instagram accounts from stored tokens, managing agent access keys, and authenticating MCP requests at `/mcp`. Screen layouts and full screen texts live in `interfaces.md`.

## Passkey registration

iHerald has one owner and uses passkeys only, with no usernames, emails or passwords (D-21). Running `bun run passkey-link` on the server produces a one-time link valid for 15 minutes; opening it in a browser registers a passkey and signs that browser in (D-22, A-15). Running the command again adds passkeys for other devices (D-23).

- **R-100** The system shall allow owner sign-in only by registered passkey and shall store no usernames, emails or passwords. (D-21)
- **R-101** When the owner runs `bun run passkey-link` on the server, the system shall create a passkey link (R-011) with a random 32-character base62 token stored only as its SHA-256 `token hash` and `expires at` set to `created at` plus 15 minutes, and print `https://<subdomain>/passkey/<token>` on the first line and `Expires in 15 minutes (works once).` on the second (opposite case: fails to start if required environment variables are missing, see `quality.md`). (D-22, A-41, A-45, A-65)
  Example: a passkey link created at 2026-12-20 19:42 UTC has `expires at` set to 2026-12-20 19:57 UTC.
- **R-102** When a browser opens an unused passkey link before its `expires at` time, the system shall start WebAuthn passkey registration with the host of `PUBLIC_URL` as the relying party and user verification required (opposite case: R-104). (D-22, A-06, A-44, A-45)
- **R-103** When WebAuthn registration succeeds for a valid passkey link, the system shall save the passkey (R-010), set `used at` on the passkey link so it cannot be reused, and sign that browser in by creating a session as in R-108 (opposite case: R-106). (D-22, D-23, A-06, A-15)
- **R-104** If a browser opens a passkey link that is unknown, already has `used at` set, or is past `expires at`, or clicks `Register passkey` after the link has expired or been used, then the system shall refuse registration and show (or switch to) the expired/used state with "This link has expired or was already used. Run bun run passkey-link on the server for a new one." (D-22, A-15, A-82)
- **R-105** The system shall allow adding passkeys for other devices by running `bun run passkey-link` again and shall keep every registered passkey valid for sign-in, with no screen to list or remove passkeys. (D-23, A-16)
- **R-106** If WebAuthn registration verification fails for a valid passkey link, then the system shall save no passkey, leave `used at` empty on the passkey link, and create no session. (D-22, A-06)

## Sign-in, sessions and sign-out

Any registered passkey can sign the owner in on its browser (D-23). A sign-in lasts 30 days from the moment of signing in, not from last use, and sign-out ends only that browser's session (D-24, A-17). Ended sessions and used or expired passkey links are removed by the hourly cleanup in `functions/media.md` (Retention and cleanup).

- **R-107** When the owner starts passkey sign-in, the system shall verify the browser's WebAuthn assertion against all registered passkeys using the host of `PUBLIC_URL` as the relying party and requiring user verification (opposite case: R-109). (D-21, D-23, A-06, A-44)
- **R-108** When passkey sign-in verification succeeds, the system shall update the passkey's `sign count`, create a session (R-012) with a random 32-character base62 token stored only as its SHA-256 `token hash` and `expires at` set to `created at` plus 30 days, and send the token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (opposite case: R-109). (D-24, A-06, A-17, A-41, A-43)
  Example: a session created at 2026-12-20 19:45 UTC has `expires at` set to 2027-01-19 19:45 UTC.
- **R-109** If passkey sign-in verification fails or matches no registered passkey, then the system shall create no session and keep the browser signed out. (D-21, A-06)
- **R-110** While a browser sends a session cookie whose `token hash` matches a stored session whose `expires at` is in the future, the system shall treat the owner as signed in and shall not extend `expires at` on use (opposite case: R-111). (D-24, A-17, A-41)
- **R-111** While a browser sends no session cookie, or sends one whose `token hash` is unknown or whose `expires at` has passed, the system shall treat the browser as signed out, show the sign-in screen for dashboard pages, and refuse `/api/*` requests with HTTP 401 and `{"error":"unauthenticated"}` (R-183 handles 401 responses in the dashboard; opposite case: R-110). (D-21, D-24, A-17, A-43, A-54, A-82)
- **R-183** When any dashboard request to the server answers HTTP 401, the dashboard shall go to the Sign in screen (opposite case: R-110). (A-82)
- **R-112** When the owner signs out, the system shall delete only that browser's session record and clear its session cookie, leaving sessions on other browsers active (opposite case: R-110). (A-17, A-43)
- **R-113** The system shall accept GET requests to `/api/*` when the browser has a live session (R-110), and shall accept POST, PUT, PATCH and DELETE requests to `/api/*` only when the browser has a live session, the request is JSON, and its `Origin` header matches `PUBLIC_URL` (opposite cases: R-111, R-114). (A-43, A-45, A-54)
- **R-114** If a POST, PUT, PATCH or DELETE request to `/api/*` is not JSON or its `Origin` header does not match `PUBLIC_URL`, then the system shall refuse the request with HTTP 403 and `{"error":"invalid origin"}`. (A-43, A-45, A-54)

## Businesses

Each business is a name plus one Meta system user token (D-25). The Businesses screen lists saved businesses in the order they were added, checks every token live against Meta (`me/accounts`) when it opens, and lets the owner add a business, rename it, replace its token, or remove it (D-26, D-27, D-28, D-29, A-20, A-48).

- **R-115** When the Businesses screen opens, the system shall list all saved businesses in the order they were added (ascending `created at`), showing each business's `name`, its `token ending` (last 4 characters) while Meta accepts the token (a rejected or unchecked token shows the status of interfaces.md's Businesses screen instead), and its `shield colour` carrying the first letter of `name` in upper case (opposite case: when no businesses exist, show the empty state in `interfaces.md`, Businesses screen). (D-27, A-19, A-48)
- **R-116** The system shall never display or return a saved business's Meta token after it is saved, exposing only its `token ending` (last 4 characters). (D-27, A-07)
- **R-117** When the Businesses screen opens, the system shall check every saved business's token in parallel against Meta Graph API `v27.0` `me/accounts`, allowing at most 10 seconds per business (opposite cases: R-119, R-120; when no businesses exist, no Meta calls are made). (D-01, D-28, A-08, A-20, A-48)
- **R-118** When Meta accepts a business's token during the Businesses screen check, the system shall show that the token works together with the Pages and linked Instagram accounts Meta reports at that moment, or "No Pages found for this token" when Meta reports no Pages (opposite cases: R-119, R-120). (D-01, D-28, A-20)
- **R-119** If Meta rejects a business's token during the Businesses screen check, then the system shall show "Meta rejected the token: `<Meta's message>`" with no date. (D-28, A-20)
- **R-120** If Meta cannot be reached for a business or the check takes longer than 10 seconds, then the system shall show "Could not reach Meta" and show no Pages for that business. (A-20, A-48)
- **R-121** When the owner adds a business, the system shall require a `name` of 1 to 60 characters that matches no saved business's `name` ignoring case (opposite case: R-122). (D-25, A-18)
- **R-122** If the `name` given when adding a business is empty, longer than 60 characters, or matches a saved business's `name` ignoring case, then the system shall refuse to save the business. (A-18)
- **R-123** When the owner adds a business, the system shall compare the submitted token's SHA-256 `token hash` against all saved businesses before saving (opposite case: R-124). (A-51)
- **R-124** If the token given when adding a business is identical to a saved business's token, then the system shall refuse to save the business and show "This token is already saved as `<name>`". (A-51)
- **R-125** When a new business passes name and duplicate-token checks, the system shall verify the token against Meta Graph API `v27.0` `me/accounts` with a 10-second timeout before saving (opposite case: R-127). (D-26, A-08, A-48, A-52)
- **R-126** When Meta accepts the token for a new business (even if it reaches no Page), the system shall save the business (R-013) with the token encrypted with AES-256-GCM using `TOKEN_KEY` (R-021), `token hash` as its SHA-256 hash, `token ending` as its last 4 characters, and `shield colour` set per R-128 (opposite case: R-127). (D-25, D-26, D-27, A-07, A-19, A-20, A-45, A-51)
- **R-127** If Meta rejects the token when adding a business, then the system shall save nothing and show Meta's error; if Meta cannot be reached or the check exceeds 10 seconds, then the system shall save nothing and show "Could not reach Meta". (D-26, A-48, A-52)
- **R-128** The system shall assign each new business's `shield colour` to the colour at position `(id - 1) mod 5` (counting from 0) of `#2A4B9B` (azure), `#2F7D55` (vert), `#6B3F8F` (purpure), `#A35A1F` (tenné), and `#1C1F26` (sable), so removing a business never changes another business's colour, and shall not allow changing it afterwards. (A-19, A-58)
  Example: the business with id 7 gets the colour at position `(7 - 1) mod 5 = 1`, counting from 0: vert `#2F7D55`.
- **R-129** When the owner renames a business with a `name` of 1 to 60 characters that matches no other saved business's `name` ignoring case, the system shall update `name` and keep `shield colour`, encrypted `token` and `created at` unchanged (opposite case: R-130). (D-29, A-18, A-19, A-48)
- **R-130** If the new `name` when renaming a business is empty, longer than 60 characters, or matches another saved business's `name` ignoring case, then the system shall refuse the rename and keep the existing `name`. (D-29, A-18)
- **R-131** When the owner replaces a business's token (including submitting the business's own current token, which is allowed), the system shall verify the submitted token against Meta Graph API `v27.0` `me/accounts` with a 10-second timeout before saving (opposite cases: R-133, R-134). (D-26, D-29, A-08, A-48, A-52, A-57)
- **R-132** When Meta accepts the replacement token (even if it reaches no Page, or is the business's own current token) and no other saved business holds the same `token hash`, the system shall overwrite the business's encrypted `token`, `token hash` and `token ending` (last 4 characters), and drop the whole in-memory Page cache for every business (R-181) (opposite cases: R-133, R-134). (D-26, D-27, D-29, A-07, A-20, A-28, A-51, A-57, A-79)
- **R-133** If Meta rejects the replacement token, then the system shall keep the business's previous token unchanged and show Meta's error; if Meta cannot be reached or the check exceeds 10 seconds, then the system shall keep the business's previous token unchanged and show "Could not reach Meta". (D-26, D-29, A-48, A-52)
- **R-134** If the replacement token matches another saved business's `token hash`, then the system shall refuse the replacement, keep the business's previous token unchanged, and show "This token is already saved as `<name>`". (D-29, A-51, A-57)
- **R-135** When the owner chooses to remove a business, the system shall ask for confirmation before removing it (opposite case: R-137). (D-29, A-21)
- **R-136** When the owner confirms removing a business, the system shall delete its row and its encrypted token, drop the whole in-memory Page cache for every business (R-018, R-181), make no change at Meta so its scheduled posts still go out, and affect only tool requests that arrive afterwards while allowing already-running tool calls to finish (R-182) (opposite case: R-137). (D-29, A-21, A-28, A-79)
- **R-137** When the owner cancels removing a business, the system shall keep the business, its token and the Page cache unchanged (opposite case: R-136). (A-21)

## Page resolution and caching

MCP tools identify a Page by its Meta Page id or an Instagram account by its Instagram user id rather than by business id. The server reads each business's Pages, Page tokens and linked Instagram accounts from `me/accounts` and caches them in memory for 5 minutes (R-020, A-28).

- **R-138** When an MCP tool looks up a Meta Page id or Instagram user id, the system shall read each business's Pages, Page tokens and linked Instagram accounts from `me/accounts` and cache them in memory for 5 minutes (R-020, R-181), skipping any business whose `me/accounts` call fails while resolving an id (`list_accounts` always reads `me/accounts` live for every business and refreshes the cache with what it gets, R-210) (opposite case: R-139). (D-01, A-28, A-76, A-79, A-80)
  Example: a business's Pages cached at 2026-12-20 20:00 UTC are reused from memory until 2026-12-20 20:05 UTC, after which the next lookup refreshes them from `me/accounts`.
- **R-139** If a Meta Page id or Instagram user id named by an MCP tool is not in the in-memory cache, then the system shall refresh every business from `me/accounts` once, skipping any business whose `me/accounts` call fails; if another business reaches the id, the call shall go on with it, and if none does, the system shall return the failure of the first failing business in the order added (Meta's error, or "Could not reach Meta") when at least one business failed, or "No business reaches `<id>`" only when every business answered. (A-28, A-76)
- **R-140** If a Page or linked Instagram account is reachable through more than one saved business, then the system shall use the business added first (lowest `created at`); replacing a token or removing a business drops the whole Page cache for every business (R-132, R-136) so later lookups re-evaluate across all remaining businesses while already-running calls finish with the token they resolved (R-182). (A-27, A-48, A-79)
- **R-181** If a `me/accounts` answer was requested before the Page cache was dropped (R-132, R-136), then the system shall not write that answer to the cache when it returns. (A-79)

## Access keys

Access keys are created on the Agent keys screen with a name, shown once, listed in creation order with when they were last used, and can be revoked after confirmation (D-31, A-21, A-59).

- **R-180** When the Agent keys screen opens, the system shall list all active access keys in the order they were created (ascending `created at`), showing each key's `name`, `created at` and `last used at` (opposite case: when no keys exist, show the empty state in `interfaces.md`, Agent keys screen). (D-31, A-59)
- **R-141** When the owner creates an access key with a `name` of 1 to 60 characters, the system shall generate a key formatted as `ihk_` followed by 28 random base62 characters, store only its SHA-256 `key hash` with `name`, `created at` and empty `last used at` (R-014, R-021), and allow two keys to share a `name` (opposite case: R-142). (D-31, A-07, A-41, A-47)
- **R-142** If the `name` given when creating an access key is empty or longer than 60 characters, then the system shall refuse to create the access key. (A-47)
- **R-143** When an access key is created, the system shall return the full key text once to the owner and never show or return it again on any later request (opposite case: R-142 when creation is refused). (D-31, A-07, A-41)
- **R-144** When the owner chooses to revoke an access key, the system shall ask for confirmation before revoking it (opposite case: R-146). (D-31, A-21)
- **R-145** When the owner confirms revoking an access key, the system shall delete the access key so it disappears from the Agent keys list and is refused on any `/mcp` request arriving afterwards, while any tool call already running finishes (R-182) (opposite case: R-146). (D-31, A-21, A-46, A-79)
- **R-146** When the owner cancels revoking an access key, the system shall keep the access key active and listed (opposite case: R-145). (A-21)

## MCP authentication

Agents connect to `https://<subdomain>/mcp` sending an access key as `Authorization: Bearer <key>` (D-30). Every valid access key can use every saved business (D-32).

- **R-147** When an HTTP request arrives at `/mcp` with an `Authorization: Bearer <key>` header whose SHA-256 hash matches a stored access key, the system shall authenticate the request and allow it to use every saved business, letting the call finish with its resolved token even if the key is later revoked or the business is removed (R-182) (opposite case: R-148). (D-30, D-32, A-41, A-46, A-79)
- **R-148** If an HTTP request arrives at `/mcp` with a missing `Authorization: Bearer <key>` header, or with an unknown or already-revoked key, then the system shall refuse the request with HTTP 401 and JSON body `{"error":"invalid access key"}` (revoking a key affects only requests arriving afterwards, R-182). (D-30, A-46, A-79)
- **R-182** While an MCP tool call is already running after resolving its token, the system shall let it finish with the token it resolved; revoking an access key or removing a business shall affect only requests that arrive afterwards. (A-79)
- **R-149** When an authenticated request arrives at `/mcp`, the system shall update the matching access key's `last used at` timestamp if `last used at` is empty or at least 1 minute earlier than the current time, and otherwise leave `last used at` unchanged (opposite case for unauthenticated requests: R-148). (D-31, A-46)
  Example: a key whose `last used at` is 2026-12-20 20:05:00 UTC keeps that value on a request at 2026-12-20 20:05:45 UTC and updates to 2026-12-20 20:06:00 UTC on a request at 2026-12-20 20:06:00 UTC.
