# iHerald MCP 0.1.0 — Brainstorm

## Brief
I want to build an MCP server called iHerald-mcp.

I've already set up the Meta side:

- I created a Meta developer app called "iHerald-mcp" (App ID: 1864755814847937).

  It has two use cases added: "Manage everything on your Page" and
  "Manage messaging & content on Instagram" (the Facebook Login setup, not Instagram Login).
  The app is unpublished / in development mode. It's only for my own businesses, not for other users.

- I have two Business Portfolios on Meta: Irixsoft and Emiritrips.

  The app is owned by Irixsoft and shared with Emiritrips.

- In each portfolio I created a System User and generated a token for it.

  So I have two tokens, one per business. Both are set to never expire.
  I'll provide them as environment variables, not in code.

- Each token has these permissions:

  pages_show_list, pages_manage_posts, pages_read_engagement, pages_manage_engagement,
  pages_read_user_content, pages_manage_metadata, read_insights,
  instagram_basic, instagram_content_publish, instagram_manage_comments,
  instagram_manage_insights, business_management, ads_management, ads_read

- Irixsoft has two Facebook Pages (Irixsoft and KampusOne). The Irixsoft Page has

  an Instagram account linked. Emiritrips has one Page with an Instagram account linked.
  I may add more Pages later, so nothing should be hardcoded.

What I want:
An MCP server that lets me manage these businesses' Facebook Pages and linked
Instagram accounts. Mainly posting (text, images, etc.), but also general Page and
Instagram management. It should support multiple businesses/tokens.

I've confirmed the tokens work with a basic me/accounts call in Graph API Explorer.
Please look into the Graph API yourself and lets brainstorm this.. It's a small shitty ass project, so let's not make it horribly complex.

## Inventory
| Item | Kind | From | Topic |
|------|------|------|-------|
| owner (the one person who logs in) | role | brief, evidence | 2 |
| agent (MCP client calling tools) | role | evidence | 2 |
| passkey | record | evidence | 2 |
| business (name + system user token) | record | brief, evidence | 2 |
| MCP access key | record | proposal | 2 |
| uploaded media file | record | evidence | 3 |
| passkey setup link from a CLI command | event | evidence | 2 |
| media cleanup on a timer | event | proposal | 3 |
| login screen | screen | evidence | 2 |
| businesses / tokens screen | screen | evidence | 2 |
| MCP tools | outside interface | brief | 1 |
| Meta Graph API v27.0 | outside system | brief, research | 1 |
| Ferrum on the user's VPS | outside system | evidence | 4 |

## Agenda
| # | Topic | File | State | Decisions |
|---|-------|------|-------|-----------|
| 1 | Scope: the MCP tools | 01-scope-tools.md | closed | D-01 to D-20 |
| 2 | App: passkey login, tokens screen, MCP access, look | 02-app-auth.md | closed | D-21 to D-36, A-01 |
| 3 | Media uploads and hosting | 03-media.md | closed | D-37 to D-44 |
| 4 | Stack and deploy | 04-stack.md | closed | D-45, A-02 to A-10 |

## Sweep
- No contradictions between topics. D-30 (access keys only) matches D-31/D-32; D-42/D-44 (hosted or public URLs) are what D-04 and D-08 post from.
- `ui-draft.html` was drawn before the pill-sidebar decision: its dashboard (screen 1) and centred-column layout are superseded by D-35 / `ui-palettes.html` option A. Its add-business dialog, new-key dialog, sign-in and empty state remain the reference for those screens, recoloured to D-34.
- Every inventory item sits in a closed topic.
- Coverage script: OK, 55 decisions, no unconfirmed product calls.
