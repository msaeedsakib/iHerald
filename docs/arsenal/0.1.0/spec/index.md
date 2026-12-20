# iHerald MCP 0.1.0 — Spec

## Purpose
iHerald lets the owner's AI agents manage the Facebook Pages and linked Instagram accounts of the owner's own businesses (today Irixsoft and Emiritrips) through one MCP server: mainly posting text, images and video, plus reading posts, handling comments and reading insights. A small dashboard is where the owner adds the businesses' Meta tokens and the agents' access keys.

## Scope
Once this release is in, the product is one Bun app on the owner's VPS that:
- signs the one owner in by passkey and shows two screens: Businesses and Agent keys
- stores each business as a name plus its Meta system user token, and finds its Pages and linked Instagram accounts live from Meta
- serves MCP at `/mcp` to agents holding an access key, with twelve tools for posting, listing, comments and insights
- takes local files from agents through one-time upload links and serves them publicly for 7 days so Meta can fetch them

It ends at Meta's Graph API: everything about posts, comments and numbers lives at Meta and is not stored. There is no OAuth, no scheduler of its own, and no screen other than sign-in, Businesses and Agent keys.

## Not in this release
- Instagram scheduling; Meta's API has none (D-14)
- Deleting Instagram posts (D-46)
- One tool that posts to Facebook and Instagram together (D-15)
- Ads (D-16)
- Messenger and Instagram direct messages (D-17)
- Page settings: about, cover photo, profile photo (D-18)
- A media library screen and an activity log screen (D-33)
- OAuth, and with it adding iHerald as a claude.ai or Claude Desktop connector (D-30)
- Resizing or cropping media (D-41)
- A screen to list or remove passkeys (A-16)
- Backups (A-22)
- A further design round before building: the design was settled in one brainstorm session (D-20)

## Glossary
- **owner**: the one person who signs in to the dashboard and runs commands on the server.
- **agent**: an MCP client (Claude Code, T3 and the like) that calls iHerald's tools with an access key.
- **business**: a name plus one Meta system user token; the token reaches that business's Pages.
- **Page**: a Facebook Page a business's token reaches, as Meta's `me/accounts` reports it.
- **Instagram account**: the Instagram professional account linked to a Page.
- **access key**: the secret an agent sends as `Authorization: Bearer <key>` to use `/mcp`.
- **passkey link**: a one-time link printed by `bun run passkey-link` that registers a passkey.
- **upload**: a file an agent sent through `create_upload`, served at the app's `/media/` path.
- **media id**: the random id of an upload; also the name of its public file.
- **media item**: what a posting tool takes for each image or video: a media id or a public `https://` URL.
- **Meta error**: the error message, code and subcode Meta's Graph API returns.
- **subdomain**: the host the app is deployed on, chosen at deploy time; `iherald.irixsoft.com` in examples.

## Sections
| Section | File |
|---------|------|
| Users and access | users.md (R-001 to R-009) |
| Data | data.md (R-010 to R-039) |
| Lifecycles | lifecycles.md (R-040 to R-049) |
| Events | events.md (R-050 to R-059) |
| Functions | functions/access.md (R-100 to R-149, R-180 to R-189), functions/media.md (R-150 to R-179), functions/tools.md (R-200 to R-269) |
| Interfaces | interfaces.md (R-300 to R-369) |
| Quality and constraints | quality.md (R-400 to R-439) |
