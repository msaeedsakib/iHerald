# iHerald MCP 0.1.0 — Ledger

## Status
| Plan | Name | Status | Entry |
|------|------|--------|-------|
| 01 | Foundation | merged | 01-foundation.md |

## For every later plan
- Plan 01: Timestamp columns in `src/db/schema.ts` store UTC epoch milliseconds as `integer` (`number`). `passkeys.publicKey` uses `blob(..., { mode: "buffer" })` (`Buffer`).
- Plan 01: The MCP SDK package is `@modelcontextprotocol/sdk` (v1.32.3, with `WebStandardStreamableHTTPServerTransport` at `@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js`) paired with `zod` v4.6.7.
- Plan 01: `web/src/index.css` defines Tailwind v4 theme tokens (`bg`, `panel`, `ink`, `primary`, `gold`, `ok`, `danger`, `muted`, `rule`, `shield-azure`, `shield-vert`, `shield-purpure`, `shield-tenne`, `shield-sable`) and `web/src/App.tsx` exports `navigate(to: string)`.
