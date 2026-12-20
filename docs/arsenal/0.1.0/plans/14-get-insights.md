# Plan 14: get_insights

**Release:** 0.1.0
**Phase:** 3
**Depends on:** Plan 09
**Covers:** R-259, R-260, R-261, R-262, R-263, R-264, R-352, R-430
**Reads:** spec/functions/tools.md, spec/interfaces.md, spec/quality.md
**Goal:** Agents can read insight numbers for a Page, an Instagram account, a Facebook post or an Instagram post, with default metrics and a default 28-day range.

## Shared names
- **Uses:** `accountTarget(args: { page_id?: string; instagram_account_id?: string }): { kind: "page"; id: string } | { kind: "instagram"; id: string }` (synchronous, no Meta call, throws `Give exactly one of page_id and instagram_account_id`) and `resolveAccount(target: { kind: "page"; id: string } | { kind: "instagram"; id: string }): Promise<{ kind: "page"; pageId: string; pageToken: string } | { kind: "instagram"; igUserId: string; pageId: string; pageToken: string }>` — from Plan 09. Call `accountTarget` first, run all of Task 1's checks, and only then call `resolveAccount`; `graph`, `TOOL_TIMEOUT_MS` — from Plan 05; `ToolError`, `toolHandler`, `registerTools` — from Plan 08

## Tasks

### Task 1: Arguments and date range (R-262, R-263, R-264)
`src/mcp/tools/get-insights.ts` takes exactly one of `page_id` and `instagram_account_id`, plus optional `post_id`, `metrics`, `since` and `until`. Refuse before calling Meta: both ids or neither (through `accountTarget`), an empty `metrics` list, `since` or `until` with a `post_id`, only one of `since` and `until`, a date that is not a real `YYYY-MM-DD` day, `since` after `until`, or an inclusive span over 90 days for a Page or over 30 days for an Instagram account. Keep the range math in a pure function: days are UTC days and both ends count. Send Meta Unix timestamps, `since` at 00:00 UTC of the first day and `until` at 00:00 UTC of the day after the last. With no range, a Page or Instagram account gets the 28 full UTC days before today, and a post gets no range (lifetime totals).

**Exact values:**
- R-262 example: "on 2026-12-21 UTC, the 28 full UTC days before today are `2026-11-23` through `2026-12-20` (28 inclusive days), sent to Meta as `since` at 2026-11-23 00:00 UTC and `until` at 2026-12-21 00:00 UTC."
- R-263 example: "`2026-11-21` to `2026-12-20` is 30 days (accepted for an Instagram account, sent to Meta as 2026-11-21 00:00 UTC to 2026-12-21 00:00 UTC); `2026-11-20` to `2026-12-20` is 31 days (refused for an Instagram account)."
- R-264: "`Give exactly one of page_id and instagram_account_id`"

**Tests:**
- R-262: on 2026-12-21 (clock injected), the default range is `since` 2026-11-23 00:00 UTC and `until` 2026-12-21 00:00 UTC as Unix timestamps
- R-263: for an Instagram account, `2026-11-21`–`2026-12-20` is accepted and sent as 2026-11-21 00:00 to 2026-12-21 00:00 UTC, and `2026-11-20`–`2026-12-20` is refused. For a Page, a 90-day span is accepted and a 91-day span is refused
- R-264: `since` after `until`, `2026-02-30`, `since` without `until`, a range with a `post_id`, and `metrics: []` are each refused with no Meta call

**Done when:** the tests pass.

### Task 2: Requests and result (R-259, R-260, R-261, R-352)
Resolve the Page token (of the Page, or of the Page the Instagram account is linked to), then, for each target:
- **Page**: `GET /{page-id}/insights` with `metric`, `period=day`, `since` and `until`.
- **Instagram account**: `GET /{ig-user-id}/insights`, always with `period=day`, `since` and `until`. `follower_count` goes in one call as a time series (`metric_type=time_series`). Every other metric (`reach` included) goes in a second call with `metric_type=total_value`. Make only the calls the requested metrics need.
- **Facebook post** (`page_id` with `post_id`): `GET /{post-id}/insights` with `metric`, no range.
- **Instagram post** (`instagram_account_id` with `post_id`): with no `metrics`, first read `GET /{media-id}?fields=media_product_type`. `STORY` gets the story defaults and anything else the feed post or reel defaults. Then `GET /{media-id}/insights` with `metric`, no range.

With a `metrics` list, request exactly those names instead of the defaults, with the same Instagram account split. Return one JSON object keyed by metric name, each holding what Meta returned for that metric. Register with `registerGetInsights`.

**Exact values:**
- R-260 defaults:

  | Target | Default Meta metrics |
  |--------|----------------------|
  | Page | `page_media_view`, `page_post_engagements`, `page_follows`, `page_video_views` |
  | Instagram account | `reach`, `views`, `follower_count`, `profile_views`, `accounts_engaged`, `total_interactions` |
  | Facebook post | `post_media_view`, `post_clicks`, `post_reactions_by_type_total` |
  | Instagram feed post or reel | `reach`, `views`, `likes`, `comments`, `saved`, `shares`, `total_interactions` |
  | Instagram story | `reach`, `views`, `total_interactions` |
- R-259: "return the numbers as Meta gives them, as one JSON object keyed by metric name, each holding what Meta returned for it, for every target"

**Tests:**
- R-260, R-261: an Instagram account with default metrics makes one `time_series` call for `follower_count` and one `total_value` call for the other five, and a given list `["reach", "follower_count"]` is split the same way
- R-260: an Instagram post whose `media_product_type` is `STORY` requests `reach,views,total_interactions`, while one that is `REELS` requests the feed post or reel defaults
- R-259: Meta's `data` array comes back as one object keyed by each item's `name`, holding that item unchanged

**Done when:** the tests pass with `fetch` mocked.

### Task 3: Live check of the default metrics (R-430)
Call each default list once against the live Graph API on the owner's Pages and Instagram accounts. Where Meta refuses a default metric, drop it by amending the spec as arsenal:spec describes, and note it in the ledger entry. If no live token is available to you, say so in the pull request and the ledger. The phase review then runs the check.

**Exact values:**
- R-430: "the default insight metric lists of A-14 — shall be tried against the live API in the first build plan that needs them; where the live API disagrees with this spec, the spec shall be amended."

**Tests:** none — a one-time manual check against the live API; automated tests never call Meta (R-429)

**Done when:** the ledger entry records which defaults Meta accepted, or that the check was handed to the phase review.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- From an MCP client: `get_insights` with a real `page_id` returns an object keyed by the four Page metrics. With a real `instagram_account_id` it returns the six account metrics. With `since` `2026-11-20` and `until` `2026-12-20` on the Instagram account, the call is refused before Meta.
