# Research

Project folder was empty at the start (no code, no earlier releases). Bun 1.5.0 is installed.

Sources: Context7 (`/websites/developers_facebook_graph-api`) until its monthly quota ran out, then the official pages on developers.facebook.com read directly. Nothing has been tried against the live API yet: the tokens are not available in this session.

## Graph API version
- Current version in all examples: **v27.0** (`https://graph.facebook.com/v27.0/...`).

## Tokens and Pages
- `GET /me/accounts` with a System User token returns the Pages the system user has access to: `id`, `name`, `access_token` (Page token), `category`, `tasks`.
- The linked Instagram account is read through the Page: `instagram_business_account` field (not shown in the fetched examples; to confirm against the live API).
- Page posting must be done with the **Page access token**, not the system user token.
- System user tokens set to never expire "do not expire based on time, though they are still subject to invalidation". Whether Page tokens derived from them also never expire is not stated; to confirm live (`/debug_token`).

## Facebook Page publishing
- Text: `POST /{page-id}/feed` with `message`. Link: same, with `link`.
- Single photo: `POST /{page-id}/photos` with `url` (public URL) **or a local file as multipart** (`source`). jpeg, bmp, png, gif, tiff; max 10 MB.
- Multi-photo: upload each with `published=false`, then `POST /{page-id}/feed` with `attached_media[n]={"media_fbid": id}`. Unused unpublished photos are deleted after ~24 h.
- Video: `POST /{page-id}/videos` with `file_url` or multipart `source`; large files via `upload_phase` start/transfer/finish.
- Scheduling: `published=false` + `scheduled_publish_time` (unix, ISO 8601). Posts: **10 minutes to 30 days** ahead. Videos: 10 minutes to 6 months. Scheduled multi-photo: photos uploaded with `temporary=true`, schedule set on the feed post with `unpublished_content_type=SCHEDULED`.
- Edit: `POST /{post-id}` with new `message`; only posts made by this app can be edited. Delete: `DELETE /{post-id}`.
- Read feed: `GET /{page-id}/feed`.
- Comments: reply / hide / delete as the Page are covered by the `MODERATE` task and `pages_manage_engagement`. Endpoint details not verified (docs page 404'd).
- Insights: `GET /{page-id}/insights?metric=...&period=...`, max 90 days per request. Many Page metrics were deprecated on 2026-06-15 across all versions; still listed: `page_post_engagements`, `page_fans`, `page_fan_adds_unique`, `page_impressions`, `page_posts_impressions`, `page_video_views`. To confirm live which return data.
- Rate limit error 80001 for Page calls made with a Page or System User token.

## Instagram publishing (Instagram API with Facebook Login, graph.facebook.com)
- Two steps: `POST /{ig-user-id}/media` creates a container, `POST /{ig-user-id}/media_publish` with `creation_id` publishes it.
- Types: feed image (`image_url`), reel (`media_type=REELS`, `video_url`), story (`media_type=STORIES`, image or video), carousel (`media_type=CAROUSEL`, `children` created with `is_carousel_item=true`).
- **Images must be at a public URL.** "We cURL your image using the passed in URL so it must be on a public server." No local upload path for images.
- Local upload exists only for video, through `rupload.facebook.com` (`upload_type=resumable`).
- Images: **JPEG only**, max 8 MB, aspect ratio 4:5 to 1.91:1, width 320–1440. Stories 9:16 recommended.
- Reels: MOV/MP4, 3 s–15 min, max 300 MB. Story video max 60 s, 100 MB.
- Carousel: up to 20 items, images and videos mixed, no reels; cropped to the first item's ratio.
- Caption: max 2200 chars, 30 hashtags, 20 @ tags. `alt_text` up to 1000 chars (images). Up to 3 `collaborators`.
- Video containers process asynchronously: poll `GET /{container-id}?fields=status_code` until `FINISHED` (`IN_PROGRESS`, `ERROR`, `EXPIRED`, `PUBLISHED`). Meta suggests once a minute for up to 5 minutes. Containers expire after 24 h.
- Publish limit: 100 API-published posts per rolling 24 h (one section of the docs still says 50); 400 containers per 24 h. `GET /{ig-user-id}/content_publishing_limit` shows usage.
- **No scheduling** on Instagram through the API. Scheduling would have to be done by our own server.
- Editing a caption or deleting published IG media: the `/media` edge says not supported; the media object itself not checked yet.
- Rate limit error 80002.

## Consequence worth deciding on
Instagram cannot take a local file for an image. Options found:
1. Only accept public image URLs.
2. Upload the local image to the Facebook Page as an unpublished photo and hand its Facebook CDN URL to Instagram (no own hosting; to try live before relying on it).
3. Host uploaded files ourselves (needs a public server).

## Corrections from the spec's fact check (2026-12-20)
Checked against developers.facebook.com only. Where this page and the list below differ, the list wins.
- Deprecated for all versions: `page_impressions` (now `page_media_view`), `page_fans` (now `page_follows`), `page_fan_adds_unique`, `page_posts_impressions`, `post_impressions` (now `post_media_view`). Still valid: `page_post_engagements`, `page_video_views`, `post_clicks`, `post_reactions_by_type_total`.
- Facebook post insights and Instagram media insights are lifetime only; Instagram media insights take no `since`/`until`. `likes`, `comments`, `saved` do not apply to stories.
- Instagram account insights: `accounts_engaged`, `profile_views`, `total_interactions`, `views` are `total_value` only; `follower_count` is `time_series` only and covers the last 30 days at most.
- `GET /{ig-media-id}/comments` returns at most 50 comments per query.
- `/{page-id}/photos` takes the text as `caption` (`message` deprecated); `/{page-id}/videos` takes `description`. `scheduled_publish_time` on both is a Unix timestamp.
- `/{page-id}/feed` returns published and unpublished posts; `/{page-id}/published_posts` returns published only.
- Carousel video items use `media_type=VIDEO`. A container's error detail is in its `status` field, not `status_code`.
- Deleting published Instagram media is supported since 2025-12-03 (`DELETE /{ig-media-id}`, Facebook Login only) but needs `instagram_manage_contents`, which the tokens do not have. Captions still cannot be edited.
- Unsettled by the docs: Page video by `file_url`; `DELETE` of a Page post (one reference page says only select developers); whether hidden Facebook comments are listed with a readable `is_hidden`. The Page feed reference also says 10 minutes to 75 days for scheduling where the posts guide says 30 days.

## MCP SDK
- `@modelcontextprotocol/typescript-sdk` (current releases v1.x and v2.x). Supports Bun. Transports: stdio (local, the client starts the process) and Streamable HTTP (remote server).
