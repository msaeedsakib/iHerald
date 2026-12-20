# Topic 1: Scope — the MCP tools

## Draft

Pages and Instagram accounts are discovered live from the stored tokens (`me/accounts`), so a new Page appears without changes (brief: "nothing should be hardcoded").

| # | Tool | What it does | Source |
|---|------|--------------|--------|
| 1 | `list_accounts` | Every business, its Pages and each Page's linked Instagram account (ids, names, @username). Agents start here. | assumed |
| 2 | `create_upload` | Returns a one-time upload URL; the agent PUTs a local image/video to it; returns a media id + the app's public URL for it. | from you (evidence: "expose a way to upload the image") |
| 3 | `fb_create_post` | Post to a Page: text, link, one or more images, or one video. Optional schedule (Meta allows 10 min–30 days ahead). | from you ("Mainly posting (text, images, etc.)"); scheduling assumed |
| 4 | `fb_list_posts` | Recent Page posts, including scheduled ones. | assumed |
| 5 | `fb_update_post` | Change a post's text (Meta: only posts made by this app). | assumed |
| 6 | `fb_delete_post` | Delete a Page post. | assumed |
| 7 | `ig_publish` | Publish to Instagram: image, carousel (≤20 items), reel, or story. Waits for Meta to finish processing video. | from you (posting); types assumed |
| 8 | `ig_list_media` | Recent Instagram posts. | assumed |
| 9 | `list_comments` | Comments on a Page post or Instagram post. | assumed ("general Page and Instagram management") |
| 10 | `reply_comment` | Reply as the Page / Instagram account. | assumed |
| 11 | `moderate_comment` | Hide, unhide or delete a comment. | assumed |
| 12 | `get_insights` | Numbers for a Page, an Instagram account, or one post. | assumed |

Out of scope for 0.1.0:

| # | Left out | Why |
|---|----------|-----|
| 13 | Instagram scheduling | Meta's API has none; it would need our own scheduler and job runner. | assumed |
| 14 | One tool that posts to Facebook and Instagram together | The agent calls both tools; nothing gained. | assumed |
| 15 | Ads (token has ads_management) | Not asked for. | assumed |
| 16 | Messenger / Instagram DMs | App use case allows it, not asked for. | assumed |
| 17 | Page settings (about, cover, profile photo) | Not asked for. | assumed |

## Corrections and Q&A

**On all lines:** "Looks fine to me by the way. Please do discuss the UI and the color scheming which you are going to decide for this dashboard. I want to see a rough draft of user interface before in this planning phase only and this brainstorm will finish only in this session."

## Decisions
- **D-01** Pages and their linked Instagram accounts are discovered live from the stored tokens through `me/accounts`; no Page or account is hardcoded.
- **D-02** Tool `list_accounts`: every business, its Pages and each Page's linked Instagram account (ids, names, @username).
- **D-03** Tool `create_upload`: returns a one-time upload URL; the agent PUTs a local image or video to it; returns a media id and the app's public URL for the file.
- **D-04** Tool `fb_create_post`: posts to a Page — text, link, one or more images, or one video — with an optional schedule 10 minutes to 30 days ahead.
- **D-05** Tool `fb_list_posts`: recent Page posts, including scheduled ones.
- **D-06** Tool `fb_update_post`: changes a Page post's text (Meta allows this only for posts made by this app).
- **D-07** Tool `fb_delete_post`: deletes a Page post.
- **D-08** Tool `ig_publish`: publishes an Instagram image, carousel (up to 20 items), reel or story, and waits for Meta to finish processing video before publishing.
- **D-09** Tool `ig_list_media`: recent Instagram posts.
- **D-10** Tool `list_comments`: comments on a Page post or an Instagram post.
- **D-11** Tool `reply_comment`: replies to a comment as the Page or the Instagram account.
- **D-12** Tool `moderate_comment`: hides, unhides or deletes a comment.
- **D-13** Tool `get_insights`: numbers for a Page, an Instagram account or one post.
- **D-14** Not in 0.1.0: Instagram scheduling (Meta's API has none).
- **D-15** Not in 0.1.0: a single tool posting to Facebook and Instagram together; the agent calls both tools.
- **D-16** Not in 0.1.0: ads.
- **D-17** Not in 0.1.0: Messenger and Instagram direct messages.
- **D-18** Not in 0.1.0: Page settings (about, cover photo, profile photo).
- **D-19** A rough draft of the dashboard UI and its colour scheme is shown and agreed during this brainstorm, not later.
- **D-20** The whole brainstorm is finished in this session.
