# Topic 4: Stack and deploy

## Draft

| # | Line | Source |
|---|------|--------|
| 1 | One Bun process (`Bun.serve`) serves the dashboard, `/mcp`, `/upload/*` and `/media/*`. | from you ("small bun app"); one process assumed |
| 2 | Dashboard: React + Tailwind, built with Vite into static files the Bun server serves. | your global preferences |
| 3 | Data: SQLite through `bun:sqlite` + Drizzle. Stores passkeys, sessions, businesses, access keys, uploads. | your global preferences; SQLite assumed |
| 4 | MCP: official TypeScript SDK, Streamable HTTP transport, stateless. | assumed |
| 5 | Passkeys: `@simplewebauthn/server` and `@simplewebauthn/browser`. | assumed |
| 6 | Meta tokens are encrypted in the database with a key from an environment variable; access keys are stored only as hashes. | assumed |
| 7 | Graph API calls go to `graph.facebook.com/v27.0` through plain `fetch`; no Meta SDK. | assumed |
| 8 | Deployed on Ferrum on the user's VPS, set up with the `ferrum-app` skill; database and media live in Ferrum's writable state dir. | from you ("host it on my VPS with Ferrum") |
| 9 | The subdomain is chosen at deploy time; mockups use `iherald.irixsoft.com` as a placeholder. | assumed |
| 10 | Tests: focused `bun test` on the Graph API request building, the upload flow and auth checks, with Meta mocked; no live Meta calls in tests. | assumed |

## Corrections and Q&A

**On lines 1–10:** "all perfect"

## Decisions
- **D-45** Deployed on Ferrum on the user's VPS; the subdomain is chosen at deploy time (`iherald.irixsoft.com` is only a mockup placeholder).
- **A-02** One Bun process (`Bun.serve`) serves the dashboard, `/mcp`, `/upload/*` and `/media/*` — smallest thing that works.
- **A-03** Dashboard in React + Tailwind, built with Vite to static files served by Bun — user's default stack.
- **A-04** SQLite via `bun:sqlite` + Drizzle for passkeys, sessions, businesses, access keys and uploads — one-user app, no database server needed.
- **A-05** MCP via the official TypeScript SDK, Streamable HTTP transport, stateless.
- **A-06** Passkeys via `@simplewebauthn/server` and `@simplewebauthn/browser`.
- **A-07** Meta tokens encrypted at rest with a key from an environment variable; access keys stored only as hashes.
- **A-08** Graph API `v27.0` called with plain `fetch`; no Meta SDK.
- **A-09** Database and media files live in Ferrum's writable state directory; Ferrum setup follows the `ferrum-app` skill.
- **A-10** Tests: focused `bun test` on Graph API request building, the upload flow and auth checks, with Meta mocked; no live Meta calls.
