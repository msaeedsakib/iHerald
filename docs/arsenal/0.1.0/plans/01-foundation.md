# Plan 01: Foundation

**Release:** 0.1.0
**Phase:** 1
**Depends on:** none
**Covers:** R-010, R-011, R-012, R-013, R-014, R-015, R-016, R-017, R-021, R-050, R-052, R-300, R-405, R-406, R-407, R-409, R-412, R-419, R-421, R-422, R-423, R-424, R-428, R-429, R-431
**Reads:** spec/index.md, spec/data.md, spec/events.md, spec/quality.md, spec/interfaces.md
**Goal:** One Bun process starts with valid environment variables (and refuses to start without them), opens the SQLite database with every table, answers `/healthz`, and serves the Vite-built React dashboard with the Heraldic palette.

## Shared names
- **Provides:** `getEnv(): Env` and `getCliEnv(): Pick<Env, "publicUrl" | "stateDir">` from `src/env.ts`, where `Env = { publicUrl: string; publicHost: string; tokenKey: Uint8Array; stateDir: string; port: number; host: string }`. `publicUrl` has no trailing slash. `publicHost` is its host name without the port (`new URL(PUBLIC_URL).hostname`, e.g. `localhost` for `http://localhost:4000`), because Plans 02 and 03 use it as the WebAuthn relying party id. Both functions parse `process.env` once, cache the result, and throw `EnvError` (message names the missing or invalid variable). Used by every later plan.
- **Provides:** `db` from `src/db/client.ts`: Drizzle over `bun:sqlite` at `<stateDir>/iherald.db`. It reads only `getCliEnv().stateDir`, never `getEnv()`, so `bun run passkey-link` can open it without `TOKEN_KEY` or `PORT`. Used by every later plan.
- **Provides:** tables `passkeys`, `passkeyLinks`, `sessions`, `businesses`, `accessKeys`, `uploads` from `src/db/schema.ts` (columns below). Used by every later plan.
- **Provides:** `randomBase62(length: number): string` and `sha256Hex(value: string): string` from `src/lib/crypto.ts`. Used by plans 02, 03, 04, 06, 07, 08, 10.
- **Provides:** `SESSION_COOKIE = "iherald_session"` and `createSession(now?: Date): { token: string; cookie: string }` from `src/auth/session.ts`. `cookie` is the whole `Set-Cookie` header value. Used by plans 02, 03 and 04.
- **Provides:** `Button` (variants `primary`, `secondary`, `danger`), `Dialog`, `Banner` (variants `ok`, `error`) and `Mono` from `web/src/components/ui.tsx`. Used by every dashboard plan.
- **Provides:** client routes in `web/src/App.tsx`, each rendering a placeholder screen from its own file: `/sign-in` → `web/src/screens/SignIn.tsx`, `/passkey/:token` → `web/src/screens/RegisterPasskey.tsx`, `/` → `web/src/screens/Businesses.tsx`, `/keys` → `web/src/screens/AgentKeys.tsx`. Later plans replace the content of their screen file and do not edit `App.tsx`. The one exception is Plan 04, which wraps `/` and `/keys` in `Shell`.

## Tasks

### Task 1: Project, scripts and Ferrum (R-422, R-428, R-431, R-405, R-406, R-407, R-421, R-429)
Create the Bun + TypeScript (strict) project at the repository root. Install every dependency the release needs, so later plans running at the same time do not touch the lockfile:
- `drizzle-orm` and `drizzle-kit`
- `@simplewebauthn/server` and `@simplewebauthn/browser`
- the official MCP TypeScript SDK (look up its current npm package name and its stateless Streamable HTTP server transport with `ctx7`), plus `zod` if the SDK needs it
- `sharp`
- `react`, `react-dom`, `vite`, `@vitejs/plugin-react`, `tailwindcss` with its Vite plugin
- the Schibsted Grotesk and IBM Plex Mono fonts, served from the app itself

Add these `package.json` scripts: `dev` (server and Vite together), `build` (Vite build of `web/` into `web/dist`), `start` (`bun src/server.ts`), `db:migrate` (applies `drizzle/` migrations), `passkey-link` (`bun src/cli/passkey-link.ts`, a file Plan 02 creates), `typecheck` (`tsc --noEmit`), and `test` (`bun test`). Add a `bunfig.toml` test preload that sets the test environment variables (`PUBLIC_URL=https://iherald.test`, which must be `https://` so app media URLs resolve in Plan 11's tests, and a valid `TOKEN_KEY` and `PORT`) and points `STATE_DIR` at a fresh temporary directory with migrations applied.

Write `ferrum.toml` following the `ferrum-app` skill: `runtime = "bun"`, `build = "bun run build"`, `migrate = "bun run db:migrate"`, `upload_limit = "300M"`, one `[processes.web]` with `start = "bun run start"` and `health = "/healthz"`, `required = ["PUBLIC_URL", "TOKEN_KEY"]`, and an `[env.STATE_DIR]` table with `default = "{{shared}}/state"`. Do not declare `PORT` or `HOST`; Ferrum sets them.

Build nothing for backups, money, multiple owners or a second process. The release has none of these.

**Exact values:**
- R-422: "One Bun process (`Bun.serve`) shall serve the dashboard, `/mcp`, `/upload/*` and `/media/*`."
- R-431: "The state directory shall be read from `STATE_DIR` (declared in `ferrum.toml` with default `{{shared}}/state`) and the listening port from Ferrum's `PORT` and `HOST`; the app shall answer `/healthz` without database work, and `ferrum.toml` shall set `upload_limit = "300M"`."
- R-406: "No backups are provided in 0.1.0"
- R-421: "The software handles no money or currency amounts in 0.1.0 (ads are out of scope)."
- R-429: "Automated tests shall use `bun test` focused on Graph API request building, the upload flow and auth checks, with Meta mocked and no live Meta calls."

**Tests:** none — project wiring and configuration, shown by `bun install`, `bun run build` and `bun run typecheck` passing

**Done when:** `bun install --frozen-lockfile`, `bun run build`, `bun run typecheck` and `bun test` all pass on a fresh clone, and `ferrum.toml` matches the values above.

### Task 2: Environment check (R-052, R-409, R-431)
`src/env.ts` reads `PUBLIC_URL` (an absolute URL; trailing slash stripped), `TOKEN_KEY` (base64 that decodes to exactly 32 bytes), `STATE_DIR` (non-empty; created if missing), `PORT` (a whole number) and `HOST` (defaults to `127.0.0.1` when unset, which suits local runs). `getEnv()` checks all of them. `getCliEnv()` checks only `PUBLIC_URL` and `STATE_DIR`, so `bun run passkey-link` works without `TOKEN_KEY` or `PORT`.

**Exact values:**
- R-052: "If `PUBLIC_URL`, `TOKEN_KEY` (32 bytes, base64), or the port and state directory environment variables required by Ferrum are missing or invalid at startup, then the server shall refuse to start."

**Tests:**
- R-052: a `TOKEN_KEY` that decodes to 31 or 33 bytes is refused and one that decodes to 32 bytes is accepted
- R-052: a missing `PUBLIC_URL` is refused with an error that names `PUBLIC_URL`

**Done when:** `bun run start` with any required variable missing prints an error naming it and exits with a non-zero status.

### Task 3: Database schema and migrations (R-010 to R-017, R-021, R-419, R-424)
Define the six tables in `src/db/schema.ts` and generate the first migration into `drizzle/`. Store every time as a UTC instant (integer milliseconds). Column names and constraints:
- `passkeys`: `credentialId` (text, base64url, unique), `publicKey` (blob), `signCount` (integer, 0 or more), `transports` (JSON list, nullable), `createdAt`.
- `passkeyLinks`: `tokenHash` (primary key), `createdAt`, `expiresAt`, `usedAt` (nullable).
- `sessions`: `tokenHash` (primary key), `createdAt`, `expiresAt`.
- `businesses`: `id` (integer primary key with SQLite `AUTOINCREMENT`, so an id is never reused after a delete and colours never shift), `name` (unique ignoring case), `tokenCiphertext`, `tokenHash` (unique), `tokenEnding`, `shieldColour`, `createdAt`.
- `accessKeys`: `id` (integer primary key), `name` (not unique), `keyHash` (unique), `createdAt`, `lastUsedAt` (nullable).
- `uploads`: `mediaId` (primary key), `uploadTokenHash` (unique), `fileName`, `type`, `extension`, `linkExpiresAt`, `size` (nullable), `receivedAt` (nullable), `hasJpegCopy` (boolean, default no), `createdAt`.

No table references another. `src/db/client.ts` opens `<stateDir>/iherald.db` with `bun:sqlite` and wraps it in Drizzle. It takes `stateDir` from `getCliEnv()` only, never `getEnv()`. The `db:migrate` script likewise needs only `STATE_DIR`, plus `PUBLIC_URL` if it goes through `getCliEnv()`.

**Exact values:**
- R-016: "No stored record points at another: sessions, businesses, access keys and uploads stand alone, and every access key can use every business."
- R-017: "These must be unique: a passkey's credential id, a business's name ignoring case, a business's token hash, every token hash and key hash, an upload's media id."
- R-021: "A Meta token is stored only encrypted with `TOKEN_KEY`; an access key, upload token, passkey link token and session token are stored only as hashes."
- R-013 shield colours: "one of #2A4B9B, #2F7D55, #6B3F8F, #A35A1F, #1C1F26"
- R-015 types: "`image/jpeg`, `image/png`, `image/webp`, `video/mp4`, `video/quicktime`"; extensions: "`jpg`, `png`, `webp`, `mp4`, `mov`"; size: "1 to 314572800"

**Tests:** none — schema and constraints; the tests of plans 02 to 10 exercise them

**Done when:** `bun run db:migrate` creates `<STATE_DIR>/iherald.db` with the six tables and their unique constraints.

### Task 4: Random values, hashes and session creation (R-012, R-021, R-412)
`randomBase62` draws from a cryptographic random source with no modulo bias. `sha256Hex` returns 64 lowercase hex characters. `createSession` makes a 32-character base62 token, stores only its SHA-256 hash with `createdAt` and `expiresAt` = `createdAt` + 30 days, and returns the token and the cookie `iherald_session=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`.

**Exact values:**
- R-012 example: created at "2026-12-20 19:45", expires at "2027-01-19 19:45"
- R-412: "use 32 random base62 characters stored only as SHA-256 hashes (R-012, R-021), and are sent in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie"

**Tests:**
- R-012: a session created at 2026-12-20 19:45 UTC is stored with `expiresAt` 2027-01-19 19:45 UTC, and only the token's SHA-256 hash is stored, never the token

**Done when:** the test passes.

### Task 5: Server shell (R-050, R-422, R-431)
`src/server.ts` checks the environment first (Task 2), then starts `Bun.serve` on `HOST` and `PORT`. Routes: `/healthz` answers `ok` with no database work; files in `web/dist` are served as static assets; any other GET that is not under `/api/`, `/auth/`, `/mcp`, `/upload/` or `/media/` gets `web/dist/index.html` so client routes work; anything unmatched under `/api/` answers 404 JSON. Later plans add their routes to this table. Plan 04 adds the startup cleanup.

**Exact values:**
- R-050 (startup row): "server starts without required environment variables | server startup (Ferrum / Bun process) | refuses to start and exits with an error (R-052)"

**Tests:** none — routing wiring, shown by running

**Done when:** `PORT=4000 bun run start` with the variables set answers `GET /healthz` with `ok`, and `GET /keys` returns the dashboard HTML.

### Task 6: Dashboard scaffold (R-300, R-423)
Create `web/`: Vite + React + Tailwind. Add every R-300 colour to the Tailwind theme, Schibsted Grotesk as the base font, and IBM Plex Mono as a `mono` font. `web/src/components/ui.tsx` holds `Button` (primary `#2A4B9B`, danger `#B3322F`, secondary), `Dialog` (modal), `Banner` (ok `#2F7D55`, error `#B3322F`) and `Mono`. `web/src/App.tsx` holds a small client router with the four routes from Shared names, each rendering its placeholder screen file. No continuously repainting animations: no spinners, pulses or shimmers.

**Exact values:**
- R-300: "page background `#EEF0F3`, panels `#FFFFFF`, text and sidebar pill `#1C1F26`, primary buttons, links and active navigation `#2A4B9B`, wordmark logo shield `#C99A1E`, ok `#2F7D55`, error and danger `#B3322F`, muted text `#5B6271`, rules `#DADEE5` — set in Schibsted Grotesk for all text and IBM Plex Mono only for URLs, keys, token endings, command snippets and ids."

**Tests:** none — styling and layout, shown by running

**Done when:** `bun run build` produces `web/dist`, and opening `/` in a browser shows a placeholder on `#EEF0F3` set in Schibsted Grotesk.

## Verification
- `bun install --frozen-lockfile && bun run build && bun run typecheck && bun test`: all pass.
- `bun run start` with `TOKEN_KEY` unset exits non-zero, printing `TOKEN_KEY`.
- With `PUBLIC_URL=http://localhost:4000`, a 32-byte base64 `TOKEN_KEY`, `STATE_DIR=./.state` and `PORT=4000`, run `bun run db:migrate && bun run start`. Then `curl localhost:4000/healthz` prints `ok`, and the browser at `http://localhost:4000/` shows the placeholder dashboard.
