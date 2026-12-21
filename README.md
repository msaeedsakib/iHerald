<p align="center">
  <img src="assets/iherald.svg" alt="iHerald" width="88" height="88">
</p>

<h1 align="center">iHerald</h1>

<p align="center">
  Self-hosted MCP server for AI agents to manage Facebook Pages and Instagram accounts via the Meta Graph API.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.1.1-2A4B9B?style=flat-square" alt="Version 0.1.1">
  <img src="https://img.shields.io/badge/Bun-000000?style=flat-square&logo=bun&logoColor=white" alt="Bun">
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript 5.8">
  <img src="https://img.shields.io/badge/React-19-20232A?style=flat-square&logo=react&logoColor=61DAFB" alt="React 19">
  <img src="https://img.shields.io/badge/Vite-8-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 8">
  <img src="https://img.shields.io/badge/Tailwind%20CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4">
  <img src="https://img.shields.io/badge/Drizzle%20ORM-0.45-C5F74F?style=flat-square&logo=drizzle&logoColor=000000" alt="Drizzle ORM 0.45">
  <img src="https://img.shields.io/badge/SQLite-bun%3Asqlite-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite">
  <img src="https://img.shields.io/badge/Model%20Context%20Protocol-1.32-1C1F26?style=flat-square&logo=modelcontextprotocol&logoColor=white" alt="Model Context Protocol SDK 1.32">
  <img src="https://img.shields.io/badge/Meta%20Graph%20API-v27.0-0467DF?style=flat-square&logo=meta&logoColor=white" alt="Meta Graph API v27.0">
</p>

## Overview

iHerald is a single-owner Bun application that exposes a Model Context Protocol (MCP) server at `/mcp` alongside a small web dashboard. The owner stores Meta system user tokens for their businesses and issues bearer access keys for AI agents.

All Facebook Pages, linked Instagram professional accounts, posts, comments, and insights live at Meta and are queried live through Meta Graph API `v27.0`. iHerald stores only local operational state (passkeys, sessions, encrypted business tokens, hashed access keys, and temporary media uploads) in SQLite.

Release `0.1.0` is under active development. The full specification lives in [docs/arsenal/0.1.0/spec/index.md](docs/arsenal/0.1.0/spec/index.md).

## Features

- Passkey-only dashboard authentication via WebAuthn, with no usernames or passwords.
- Multi-business management with live Meta token checks and Page / Instagram discovery.
- Stateless Streamable HTTP MCP server at `/mcp` authenticated with bearer access keys.
- Twelve MCP tools specified for `0.1.0` covering account discovery, uploads, Facebook posts, Instagram publishing, comments, and insights.
- One-time local file upload links (up to 300 MB) served publicly at `/media/` for 7 days so Meta can fetch images and videos directly.
- Single Bun process serving the API, MCP endpoint, media routes, and static React dashboard, backed by SQLite via Drizzle ORM.

## How it works

1. **Owner setup**: On the server, the owner runs `bun run passkey-link` to generate a one-time registration URL and registers a passkey in the browser.
2. **Businesses**: In the dashboard, the owner adds each business with a name and a Meta system user token. iHerald verifies the token against Meta `me/accounts` and discovers its Pages and linked Instagram accounts.
3. **Agent access keys**: The owner creates named access keys (`ihk_...`) in the dashboard.
4. **Agent calls**: AI agents connect to `/mcp` with `Authorization: Bearer <key>`. Every valid key can reach every configured business.
5. **Meta Graph API**: Tool calls resolve the target Page or linked Instagram account, call Meta Graph API `v27.0` with the derived Page token, and return Meta's results or errors directly.

## MCP tools

The `0.1.0` specification ([docs/arsenal/0.1.0/spec/interfaces.md](docs/arsenal/0.1.0/spec/interfaces.md)) defines twelve tools at `/mcp`. Implementation of the full `0.1.0` tool set is in progress.

| Tool | What it does |
| --- | --- |
| `list_accounts` | Queries Meta `me/accounts` live for every saved business and returns its Facebook Pages and linked Instagram accounts. |
| `create_upload` | Creates a one-time upload link (valid for 15 minutes) and returns a `media_id` and public `/media/` URL for JPEG, PNG, WebP, MP4, or QuickTime files. |
| `fb_create_post` | Publishes or schedules a Facebook Page post (`text`, `link`, `images`, or `video`), with optional scheduling 10 minutes to 30 days ahead. |
| `fb_list_posts` | Returns a Facebook Page's scheduled posts and paginated published posts (25 by default, up to 100). |
| `fb_update_post` | Updates the text of a Facebook Page post or video created by this app. |
| `fb_delete_post` | Deletes a Facebook Page post. |
| `ig_publish` | Publishes an Instagram `image`, `carousel` (2 to 20 items), `reel`, or `story` and returns the new `media_id` and `permalink`. |
| `ig_list_media` | Lists recent Instagram posts with cursor pagination (25 by default, up to 100). |
| `list_comments` | Lists top-level comments and replies (including hidden comments) on a Facebook Page post or Instagram post. |
| `reply_comment` | Replies to a comment as the Facebook Page or Instagram account. |
| `moderate_comment` | Hides, unhides, or deletes a comment on a Facebook Page post or Instagram post. |
| `get_insights` | Reads account or post insights for a Facebook Page or Instagram account, defaulting to the previous 28 full UTC days for account queries. |

## Getting started

### Prerequisites

- Bun
- A Meta Business system user token with access to the Facebook Pages (and linked Instagram professional accounts) you want to manage

### Install

```bash
bun install
```

### Environment variables

Environment variables are validated at startup in [src/env.ts](src/env.ts).

| Variable | Required | Description |
| --- | --- | --- |
| `PUBLIC_URL` | Yes | Absolute `http://` or `https://` URL where iHerald is reached. Used for WebAuthn relying party host, origin checks, passkey links, and public `/media/` URLs. |
| `TOKEN_KEY` | Yes | Base64-encoded 32-byte key for AES-256-GCM encryption of stored Meta tokens (for example, `openssl rand -base64 32`). |
| `STATE_DIR` | Yes | Directory for the SQLite database (`iherald.db`) and uploaded media files. Created automatically if missing. |
| `PORT` | Yes | Listening port for the Bun server (1 to 65535). In dev mode, Vite proxies backend routes to `http://127.0.0.1:${PORT}` (falling back to `4000`). |
| `HOST` | No | Bind address for the Bun server. Defaults to `127.0.0.1`. |

### Migrate and run

Apply the SQLite migrations (requires `STATE_DIR`) and start the development servers:

```bash
bun run db:migrate
bun run dev
```

For a production build served directly by Bun:

```bash
bun run build
bun run db:migrate
bun run start
```

### First sign-in

iHerald has no password sign-in or self-registration. Generate a one-time passkey link on the server (requires `PUBLIC_URL` and `STATE_DIR`):

```bash
bun run passkey-link
```

The command prints a registration URL valid for 15 minutes and usable once. Open it in a WebAuthn-capable browser to create a passkey and sign in to the dashboard.

## Connecting an agent

Create an access key in the dashboard under **Agent keys** and configure your MCP client to use the Streamable HTTP endpoint at `/mcp` with a bearer token.

Generic MCP client configuration:

```json
{
  "mcpServers": {
    "iherald": {
      "type": "http",
      "url": "https://your-iherald-host.example/mcp",
      "headers": {
        "Authorization": "Bearer ihk_your_access_key"
      }
    }
  }
}
```

Claude Code CLI:

```bash
claude mcp add --transport http iherald https://your-iherald-host.example/mcp \
  --header "Authorization: Bearer ihk_your_access_key"
```

There is no OAuth flow; requests without a valid bearer key receive HTTP `401`.

## Ads skills

iHerald itself does not handle ads. The agent skills in [skills/](skills/) cover them on top of Meta's own [Ads MCP server](https://developers.facebook.com/documentation/ads-commerce/ads-ai-connectors/ads-mcp-server/ads-mcp-server-overview), which has to be connected to the agent separately. They are written to only read from Meta: none of them creates, changes or activates an ad.

| Skill | What it does |
| --- | --- |
| [`competitor-watch`](skills/competitor-watch/SKILL.md) | Saves competitors' public ads from the Meta Ad Library and reports what is new, which hooks and offers they use, and which angles nobody uses. Needs at least one active ad account. |
| [`ad-copy`](skills/ad-copy/SKILL.md) | Writes ad variations from a business's confirmed facts and scores ads before money is spent on them. |
| [`ads-check`](skills/ads-check/SKILL.md) | Compares the last 7 days of an ad account with the 7 days before and lists delivery, tracking, fatigue and cost problems. |

Brand files, competitor snapshots and reports are kept in `~/.iherald/<business>/` on the machine running the agent, not in this repository.

Install for Claude Code from the repository root:

```bash
mkdir -p ~/.claude/skills
for skill in competitor-watch ad-copy ads-check; do
  ln -sfn "$PWD/skills/$skill" ~/.claude/skills/$skill
done
```

## Scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `bun run dev` | Runs the Bun server and Vite dev server in parallel. |
| `dev:server` | `bun run dev:server` | Starts `src/server.ts` with Bun watch mode. |
| `dev:web` | `bun run dev:web` | Starts the Vite dev server for `web/`. |
| `build` | `bun run build` | Builds the React dashboard into `web/dist`. |
| `start` | `bun run start` | Runs the production Bun server (`src/server.ts`). |
| `db:migrate` | `bun run db:migrate` | Applies Drizzle SQLite migrations to `$STATE_DIR/iherald.db`. |
| `passkey-link` | `bun run passkey-link` | Generates a one-time WebAuthn passkey registration link. |
| `typecheck` | `bun run typecheck` | Runs `tsc --noEmit`. |
| `test` | `bun test` | Runs the Bun test suite. |

## Project structure

```text
assets/          Logo and static brand assets (iherald.svg)
docs/            Release 0.1.0 specification (docs/arsenal/0.1.0/spec/)
drizzle/         SQLite migrations generated by Drizzle Kit
skills/          Agent skills for ads work, used with Meta's Ads MCP server
src/             Bun server, WebAuthn auth, business store, Meta client, MCP endpoint, CLI
web/             React, Vite, and Tailwind CSS v4 dashboard
ferrum.toml      Deployment manifest for Ferrum
```

## Deployment

iHerald ships with [ferrum.toml](ferrum.toml) for deployment with Ferrum using the `bun` runtime. The manifest configures frozen-lockfile install, `bun run build`, `bun run db:migrate`, `bun run start`, health checks on `/healthz`, a `300M` upload limit, `STATE_DIR` (default `{{shared}}/state`), and required `PUBLIC_URL` and `TOKEN_KEY` environment variables.

## Security notes

- **Passkeys**: Dashboard sign-in uses WebAuthn (`@simplewebauthn/server` and `@simplewebauthn/browser`) with user verification required and relying party bound to the `PUBLIC_URL` host. Registration links use 32 random base62 characters, are stored only as SHA-256 hashes, work once, and expire after 15 minutes.
- **Sessions and origin checks**: Owner sessions last 30 days, are stored only as SHA-256 hashes, and use `HttpOnly`, `Secure`, `SameSite=Lax` cookies. Mutating `/api/*` requests require `application/json` and an `Origin` header matching `PUBLIC_URL`.
- **Encrypted Meta tokens**: Business system user tokens are encrypted at rest in SQLite with AES-256-GCM using `TOKEN_KEY`. Saved tokens are never shown again; the dashboard displays only the last 4 characters.
- **Hashed agent access keys**: Access keys (`ihk_` followed by 28 random base62 characters) are displayed once at creation and stored only as SHA-256 hashes. Revoking a key rejects subsequent `/mcp` requests immediately.
- **Temporary media uploads**: One-time `/upload/<token>` links are stored as SHA-256 hashes and expire after 15 minutes (300 MB limit). Uploaded files are served publicly at `/media/<media_id>.<ext>` using unguessable 22-character base62 IDs with `X-Content-Type-Options: nosniff`, return HTTP `404` once 7 days old, and are removed during hourly cleanup.
