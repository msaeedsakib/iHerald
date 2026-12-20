# iHerald MCP 0.1.0 — Ledger

## Status
| Plan | Name | Status | Entry |
|------|------|--------|-------|
| 01 | Foundation | merged | 01-foundation.md |
| 02 | Passkey registration | merged | 02-passkey-registration.md |
| 03 | Passkey sign-in | merged | 03-passkey-sign-in.md |
| 04 | Sessions, shell and cleanup | merged | 04-sessions-shell-cleanup.md |
| 05 | Businesses list | merged | 05-businesses-list.md |
| 06 | Agent keys | merged | 06-agent-keys.md |
| 07 | Add business | merged | 07-add-business.md |
| 08 | MCP endpoint and list_accounts | merged | 08-mcp-endpoint-list-accounts.md |
| 09 | Page resolution and fb_list_posts | merged | 09-page-resolution-fb-list-posts.md |
| 10 | Uploads | merged | 10-uploads.md |
| 11 | Media serving and media items | merged | 11-media-serving-items.md |
| 12 | fb_update_post and fb_delete_post | merged | 12-fb-update-delete-post.md |
| 13 | ig_list_media and comments | merged | 13-ig-list-media-comments.md |
| 14 | get_insights | merged | 14-get-insights.md |
| 15 | Manage businesses | merged | 15-manage-businesses.md |
| 16 | fb_create_post | merged | 16-fb-create-post.md |
| 17 | ig_publish | merged | 17-ig-publish.md |

## For every later plan
- Plan 01: Timestamp columns in `src/db/schema.ts` store UTC epoch milliseconds as `integer` (`number`). `passkeys.publicKey` uses `blob(..., { mode: "buffer" })` (`Buffer`).
- Plan 01: The MCP SDK package is `@modelcontextprotocol/sdk` (v1.32.3, with `WebStandardStreamableHTTPServerTransport` at `@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js`) paired with `zod` v4.6.7.
- Plan 01: `web/src/index.css` defines Tailwind v4 theme tokens (`bg`, `panel`, `ink`, `primary`, `gold`, `ok`, `danger`, `muted`, `rule`, `shield-azure`, `shield-vert`, `shield-purpure`, `shield-tenne`, `shield-sable`) and `web/src/App.tsx` exports `navigate(to: string)`.
- Plan 09: `src/meta/page-cache.ts` holds the Page cache in module state. Tests that run tools or `list_accounts` call `dropPageCache()` in `afterEach`.
- Plans 12, 13, 14, 16 and 17: the R-430 live Meta checks were not run. The owner waived them at the Phase 3 review and will report anything that fails in real use.

## Decided for the user
1. Plan 02: the owner's passkey is labelled user name `Owner`, display name `iHerald Owner` in the passkey manager. Owner: accepted.
2. Plan 07: leading and trailing spaces on a business name or pasted token are trimmed before checking and saving, so whitespace only is refused as empty. Owner: accepted.
