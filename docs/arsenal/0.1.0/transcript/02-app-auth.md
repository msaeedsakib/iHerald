# Topic 2: App — passkey login, tokens screen, agent access, look

## Draft

Mockup: `ui-draft.html` in this folder.

| # | Line | Source |
|---|------|--------|
| 1 | One owner. No usernames, emails or passwords: passkeys only. | from you ("simple ... authentication in it with passkey") |
| 2 | `bun run passkey-link` on the server prints a one-time link; it works for 15 minutes; opening it registers a passkey in that browser. | from you (CLI command, link); 15 minutes assumed |
| 3 | Running it again adds a passkey for another device; every registered passkey can sign in. | assumed |
| 4 | A sign-in lasts 30 days on that browser. | assumed |
| 5 | A business is a name plus its system user token. | from you ("simple interface to add tokens") |
| 6 | Saving checks the token with Meta (`me/accounts`). A token Meta rejects is not saved, and Meta's error is shown. | assumed |
| 7 | A saved token is never shown again; the dashboard shows only its last 4 characters. | assumed |
| 8 | Each business shows its Pages and linked Instagram accounts as Meta reports them now, and whether the token still works. | assumed |
| 9 | A business can be renamed, have its token replaced, or be removed. | assumed |
| 10 | Agents connect to `https://<subdomain>/mcp` and send an access key as `Authorization: Bearer <key>`. | assumed |
| 11 | Access keys are created on the dashboard with a name, shown once, list when they were last used, and can be revoked. | assumed |
| 12 | Every access key can use every business. | assumed |
| 13 | No media library screen and no activity log screen in 0.1.0. | assumed |

### Look

Theme: a herald carries arms, so each business gets a small heraldic shield in its own tincture. That shield is the one decorative element; everything else is quiet.

| # | Token | Hex | Use | Source |
|---|-------|-----|-----|--------|
| 14 | Argent | `#EEF0F3` | page background (cool grey, not cream) | assumed |
| 15 | White | `#FFFFFF` | panels | assumed |
| 16 | Sable | `#1C1F26` | text | assumed |
| 17 | Azure | `#2A4B9B` | primary buttons, links, focus ring | assumed |
| 18 | Or | `#C99A1E` | wordmark shield only | assumed |
| 19 | Vert / Gules | `#2F7D55` / `#B3322F` | token works / token rejected, errors | assumed |
| 20 | Type | Schibsted Grotesk for everything; IBM Plex Mono only for URLs, keys and ids | assumed |
| 21 | Layout | one left-aligned column, max 880 px; two sections: Businesses, Connect an agent | assumed |

## Corrections and Q&A

**Before the draft was shown (user, mid-turn):** "I want two three different options and not three at least two different options. I will tell you a rough or you can decide the color palettes here with me here in the chat and then for the dashboard I want a simple interface minimal with the sidebar as a pill and rest every rest all the space can be used up by the screens screen for like operational stuff. this is as simple as it gets."

→ Line 21 (one centred column, two stacked sections) replaced: a pill-shaped sidebar holds navigation, the rest of the window is the current screen. Palette shown as three options in `ui-palettes.html`.

Options shown: A Heraldic (cool grey #EEF0F3, sable pill #1C1F26, azure #2A4B9B, gold mark #C99A1E) / B Night watch (dark slate, gold actions) / C Vert (green-white, forest green pill, plum shields).

**On the options and lines 1–13:** "Go with Heraldic, rest looks fine"

**Q1.** How agents connect (line 10): an access key works in Claude Code, T3 and any MCP config that can send a header. Adding iHerald as a connector in claude.ai (web or mobile) or in Claude Desktop's connector settings needs OAuth instead. Which do you want?
Options: Access keys only (recommended) / Access keys + OAuth
**Answer:** Access keys only.

## Decisions
- **D-21** One owner; sign-in is by passkey only — no usernames, emails or passwords.
- **D-22** `bun run passkey-link` on the server prints a one-time link valid for 15 minutes; opening it registers a passkey in that browser.
- **D-23** Running `passkey-link` again adds a passkey for another device; every registered passkey can sign in.
- **D-24** A sign-in lasts 30 days on that browser.
- **D-25** A business is a name plus its Meta system user token.
- **D-26** Saving a business checks its token against Meta (`me/accounts`); a token Meta rejects is not saved and Meta's error is shown.
- **D-27** A saved token is never shown again; the dashboard shows only its last 4 characters.
- **D-28** Each business shows its Pages and linked Instagram accounts as Meta reports them at that moment, and whether its token still works.
- **D-29** A business can be renamed, have its token replaced, or be removed.
- **D-30** Agents connect to `https://<subdomain>/mcp` with an access key sent as `Authorization: Bearer <key>`; no OAuth, so iHerald is not addable as a claude.ai / Claude Desktop connector.
- **D-31** Access keys are created on the Agent keys screen with a name, shown once, list when they were last used, and can be revoked.
- **D-32** Every access key can use every business.
- **D-33** Not in 0.1.0: a media library screen and an activity log screen.
- **D-34** Palette A "Heraldic": background #EEF0F3, panels #FFFFFF, text and sidebar pill #1C1F26, primary/links/active nav #2A4B9B, logo shield gold #C99A1E, ok #2F7D55, error #B3322F, muted text #5B6271, rules #DADEE5.
- **D-35** Layout: a floating pill-shaped sidebar on the left (logo shield, Businesses, Agent keys, Sign out); the current screen uses all remaining space. Mockup: `ui-palettes.html` option A, dialogs and sign-in in `ui-draft.html`.
- **D-36** Each business is shown with a small heraldic shield in its own colour carrying its initial; this is the dashboard's only decorative element.
- **A-01** [confirmed] Type: Schibsted Grotesk for all text; IBM Plex Mono only for URLs, keys and ids — shown in the mockups, user accepted.
