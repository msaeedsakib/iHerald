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

## For every later plan
- Plan 01: Timestamp columns in `src/db/schema.ts` store UTC epoch milliseconds as `integer` (`number`). `passkeys.publicKey` uses `blob(..., { mode: "buffer" })` (`Buffer`).
- Plan 01: The MCP SDK package is `@modelcontextprotocol/sdk` (v1.32.3, with `WebStandardStreamableHTTPServerTransport` at `@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js`) paired with `zod` v4.6.7.
- Plan 01: `web/src/index.css` defines Tailwind v4 theme tokens (`bg`, `panel`, `ink`, `primary`, `gold`, `ok`, `danger`, `muted`, `rule`, `shield-azure`, `shield-vert`, `shield-purpure`, `shield-tenne`, `shield-sable`) and `web/src/App.tsx` exports `navigate(to: string)`.
