# Users and access

- **R-001** The software has these roles. (D-21, D-30, D-42)

| Role | Who they are | What they come to do |
|------|--------------|----------------------|
| owner | the one person who runs commands on the server and signs in to the dashboard | register passkeys, add or manage businesses and their Meta tokens, and create or revoke agent access keys |
| agent | an MCP client (Claude Code, T3 and the like) holding an access key | list accounts, upload local media files, publish and manage Facebook Page posts and Instagram media, handle comments, and read insights |
| anyone | any unauthenticated caller on the internet, including Meta's servers | fetch an uploaded media file (or its JPEG copy) from its public `/media/` URL |

- **R-002** Each role may do the following to each stored record and Meta object. (D-02, D-03, D-04, D-05, D-06, D-07, D-08, D-09, D-10, D-11, D-12, D-13, D-22, D-23, D-25, D-27, D-28, D-29, D-31, D-33, D-37, D-42, D-43, D-46, A-15, A-16, A-17, A-21, A-37, A-39, A-40, A-42, A-46, A-53, A-61, A-78)

| Record | Create | Read | Change | Remove |
|--------|--------|------|--------|--------|
| passkey (R-010) | owner (by opening an unused passkey link) | nobody (read only by the software during sign-in; no screen lists passkeys) | nobody (only the software updates `sign count` on sign-in) | nobody (no screen removes passkeys in 0.1.0) |
| passkey link (R-011) | owner (by running `bun run passkey-link` on the server) | owner (printed once to the server terminal) | nobody (the software marks it used when a passkey is registered) | nobody (deleted by the hourly cleanup once used or expired) |
| session (R-012) | owner (by signing in with a passkey or registering a passkey) | nobody (checked only by the software via the session cookie) | nobody (fixed 30 days from sign-in) | owner (current browser only, on sign out; expired sessions are removed by the hourly cleanup) |
| business (R-013) | owner | owner (name, token last 4 characters, live Pages, linked Instagram accounts, token status); agent (name, live Pages and linked Instagram accounts via `list_accounts`; never the token) | owner (rename or replace token) | owner (after confirmation) |
| access key (R-014) | owner | owner (full key shown once at creation; thereafter name, created date and last used time) | nobody (the software updates `last used at` at most once a minute on MCP requests) | owner (revoking deletes the key after confirmation) |
| upload (R-015) | agent (via `create_upload`, then HTTP PUT to the one-time upload URL) | agent (receives media id and public URL from `create_upload`); anyone (fetches the file and any JPEG copy at `/media/<id>.<ext>` via GET or HEAD without sign-in while less than 7 days old; no media library screen exists for the owner) | agent (once, by starting an HTTP PUT before the 15-minute link expires; the software may also write a JPEG copy on first use) | nobody (counts as deleted immediately at 7 days old, or unknown once an unused link expires, and deleted from disk by the hourly cleanup unless a PUT is currently receiving its file) |
| Page posts (at Meta) | agent (via `fb_create_post`) | agent (via `fb_list_posts`) | agent (post text only, via `fb_update_post`, for posts made by this app) | agent (via `fb_delete_post`) |
| Instagram media (at Meta) | agent (via `ig_publish`) | agent (via `ig_list_media`) | nobody (no tool in 0.1.0) | nobody (no tool in 0.1.0) |
| comments (at Meta) | agent (replies only, via `reply_comment`) | agent (via `list_comments`) | agent (hide or unhide only, via `moderate_comment`) | agent (via `moderate_comment`) |
| insights (at Meta) | nobody (computed by Meta) | agent (via `get_insights`) | nobody (read-only from Meta) | nobody (read-only from Meta) |

- **R-003** The dashboard has one owner only, with no usernames, emails or passwords; every registered passkey belongs to that owner and can sign in, and no screen lists or removes passkeys in 0.1.0. (D-21, D-23, A-16)
- **R-004** Every access key grants the same access to every business and every MCP tool; access keys are not scoped to specific businesses or tools. (D-30, D-32)
- **R-005** An agent authenticates to `/mcp` only by sending an access key as `Authorization: Bearer <key>` and sends media files only to the one-time `/upload/<token>` URL returned by `create_upload`; no OAuth is offered. (D-30, D-37, A-39)
- **R-006** Uploaded files at `/media/<id>.<ext>` and any JPEG copy at `/media/<id>.jpg` are readable via GET or HEAD without sign-in or an access key by anyone holding the URL while less than 7 days old, relying on the unguessable 22-character base62 media id. (D-42, A-37, A-40, A-41, A-53, A-61)
- **R-007** A saved Meta system user token is never returned in full to the owner or to any agent; the dashboard displays only its last 4 characters. (D-27, A-07)
