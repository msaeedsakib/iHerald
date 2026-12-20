import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveMediaItems, type ResolvedMedia } from "../../media/items";
import { GraphError, graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { resolvePage } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

const MIN_SCHEDULE_AHEAD_MS = 10 * 60 * 1000;
const MAX_SCHEDULE_AHEAD_MS = 30 * 24 * 60 * 60 * 1000;
const ISO_8601_WITH_OFFSET_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|([+-])(\d{2}):?(\d{2}))$/;

const ALLOWED_ARG_KEYS = new Set([
  "page_id",
  "kind",
  "message",
  "link",
  "media",
  "schedule_time",
]);

export type FbPostKind = "text" | "link" | "images" | "video";

export type FbCreatePostArgs = {
  page_id: string;
  kind: string;
  message?: string;
  link?: string;
  media?: string[];
  schedule_time?: string;
};

export type FbCreatePostOptions = {
  now?: () => number;
};

export type FbCreatePostResult = {
  id: string;
  schedule_time?: string;
};

type MetaIdResponse = {
  id?: unknown;
};

type ParsedScheduleTime = {
  unixSeconds: number;
  isoUtc: string;
};

function parseLinkUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new ToolError("link is required for link posts");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ToolError("link must be a valid URL");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.hostname.length === 0
  ) {
    throw new ToolError("link must be a valid http:// or https:// URL");
  }
  return trimmed;
}

export function parseScheduleTime(raw: string, nowMs: number): ParsedScheduleTime {
  const match = ISO_8601_WITH_OFFSET_RE.exec(raw);
  if (!match) {
    throw new ToolError(
      "schedule_time must be a valid ISO 8601 timestamp with a UTC offset or Z",
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const ms = match[7] !== undefined ? Number(match[7].slice(0, 3).padEnd(3, "0")) : 0;

  if (hour > 23 || minute > 59 || second > 59) {
    throw new ToolError(
      "schedule_time must be a valid ISO 8601 timestamp with a UTC offset or Z",
    );
  }

  const localUtcMs = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const check = new Date(localUtcMs);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new ToolError(
      "schedule_time must be a valid ISO 8601 timestamp with a UTC offset or Z",
    );
  }

  let offsetMs = 0;
  if (match[8] !== "Z") {
    const sign = match[9] === "+" ? 1 : -1;
    const offsetHour = Number(match[10]);
    const offsetMinute = Number(match[11]);
    if (offsetHour > 23 || offsetMinute > 59) {
      throw new ToolError(
        "schedule_time must be a valid ISO 8601 timestamp with a UTC offset or Z",
      );
    }
    offsetMs = sign * (offsetHour * 60 + offsetMinute) * 60 * 1000;
  }

  const scheduledMs = localUtcMs - offsetMs;
  const deltaMs = scheduledMs - nowMs;
  if (deltaMs < MIN_SCHEDULE_AHEAD_MS || deltaMs > MAX_SCHEDULE_AHEAD_MS) {
    throw new ToolError("schedule_time must be between 10 minutes and 30 days ahead");
  }

  return {
    unixSeconds: Math.floor(scheduledMs / 1000),
    isoUtc: new Date(scheduledMs).toISOString(),
  };
}

function extractCreatedId(response: MetaIdResponse): string {
  if (typeof response.id !== "string" || response.id.length === 0) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }
  return response.id;
}

export async function fbCreatePost(
  args: FbCreatePostArgs,
  options?: FbCreatePostOptions,
): Promise<FbCreatePostResult> {
  for (const [key, value] of Object.entries(args)) {
    if (!ALLOWED_ARG_KEYS.has(key) && value !== undefined) {
      throw new ToolError(`Unsupported argument: ${key}`);
    }
  }

  const pageId = typeof args.page_id === "string" ? args.page_id.trim() : "";
  if (pageId.length === 0) {
    throw new ToolError("page_id is required");
  }
  if (pageId === "." || pageId === "..") {
    throw new ToolError("Invalid page_id");
  }

  if (
    args.kind !== "text" &&
    args.kind !== "link" &&
    args.kind !== "images" &&
    args.kind !== "video"
  ) {
    throw new ToolError("kind must be text, link, images or video");
  }
  const kind: FbPostKind = args.kind;

  let linkUrl: string | undefined;
  if (kind === "text") {
    if (args.link !== undefined) {
      throw new ToolError("link is not allowed for text posts");
    }
    if (args.media !== undefined) {
      throw new ToolError("media is not allowed for text posts");
    }
    if (typeof args.message !== "string" || args.message.trim().length === 0) {
      throw new ToolError("message is required for text posts");
    }
  } else if (kind === "link") {
    if (args.media !== undefined) {
      throw new ToolError("media is not allowed for link posts");
    }
    if (typeof args.link !== "string") {
      throw new ToolError("link is required for link posts");
    }
    linkUrl = parseLinkUrl(args.link);
  } else if (kind === "images") {
    if (args.link !== undefined) {
      throw new ToolError("link is not allowed for images posts");
    }
    if (!Array.isArray(args.media) || args.media.length === 0) {
      throw new ToolError("media must contain at least one item for images posts");
    }
  } else {
    if (args.link !== undefined) {
      throw new ToolError("link is not allowed for video posts");
    }
    if (!Array.isArray(args.media) || args.media.length !== 1) {
      throw new ToolError("media must contain exactly one item for video posts");
    }
  }

  const now = options?.now ?? Date.now;
  let scheduled: ParsedScheduleTime | undefined;
  if (args.schedule_time !== undefined) {
    if (typeof args.schedule_time !== "string") {
      throw new ToolError(
        "schedule_time must be a valid ISO 8601 timestamp with a UTC offset or Z",
      );
    }
    scheduled = parseScheduleTime(args.schedule_time, now());
  }

  let resolvedMedia: ResolvedMedia[] = [];
  if (kind === "images" || kind === "video") {
    resolvedMedia = await resolveMediaItems(args.media!, "facebook", { now });
    if (kind === "images") {
      for (const item of resolvedMedia) {
        if (item.source === "upload" && item.kind === "video") {
          throw new ToolError("images posts cannot include a video upload");
        }
      }
    } else {
      const item = resolvedMedia[0]!;
      if (item.source === "upload" && item.kind === "image") {
        throw new ToolError("video posts cannot include an image upload");
      }
    }
  }

  const resolvedPage = await resolvePage(pageId, { now });
  const encodedPageId = encodeURIComponent(resolvedPage.pageId);
  const message =
    typeof args.message === "string" && args.message.length > 0 ? args.message : undefined;

  let createdId: string;

  if (kind === "text") {
    const params: Record<string, string | number | boolean | undefined> = {
      message: args.message,
    };
    if (scheduled) {
      params.published = false;
      params.scheduled_publish_time = scheduled.unixSeconds;
    }
    const response = await graph<MetaIdResponse>(
      resolvedPage.pageToken,
      `${encodedPageId}/feed`,
      {
        method: "POST",
        params,
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    );
    createdId = extractCreatedId(response);
  } else if (kind === "link") {
    const params: Record<string, string | number | boolean | undefined> = {
      link: linkUrl,
      message,
    };
    if (scheduled) {
      params.published = false;
      params.scheduled_publish_time = scheduled.unixSeconds;
    }
    const response = await graph<MetaIdResponse>(
      resolvedPage.pageToken,
      `${encodedPageId}/feed`,
      {
        method: "POST",
        params,
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    );
    createdId = extractCreatedId(response);
  } else if (kind === "images") {
    const photoIds: string[] = [];
    for (const item of resolvedMedia) {
      const photoParams: Record<string, string | number | boolean | undefined> = {
        url: item.url,
        published: false,
      };
      if (scheduled) {
        photoParams.temporary = true;
      }
      const photoResponse = await graph<MetaIdResponse>(
        resolvedPage.pageToken,
        `${encodedPageId}/photos`,
        {
          method: "POST",
          params: photoParams,
          timeoutMs: TOOL_TIMEOUT_MS,
        },
      );
      photoIds.push(extractCreatedId(photoResponse));
    }

    const feedParams: Record<string, string | number | boolean | undefined> = {
      message,
    };
    for (let i = 0; i < photoIds.length; i += 1) {
      feedParams[`attached_media[${i}]`] = JSON.stringify({ media_fbid: photoIds[i] });
    }
    if (scheduled) {
      feedParams.published = false;
      feedParams.scheduled_publish_time = scheduled.unixSeconds;
      feedParams.unpublished_content_type = "SCHEDULED";
    }
    const feedResponse = await graph<MetaIdResponse>(
      resolvedPage.pageToken,
      `${encodedPageId}/feed`,
      {
        method: "POST",
        params: feedParams,
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    );
    createdId = extractCreatedId(feedResponse);
  } else {
    const params: Record<string, string | number | boolean | undefined> = {
      file_url: resolvedMedia[0]!.url,
      description: message,
    };
    if (scheduled) {
      params.published = false;
      params.scheduled_publish_time = scheduled.unixSeconds;
    }
    const response = await graph<MetaIdResponse>(
      resolvedPage.pageToken,
      `${encodedPageId}/videos`,
      {
        method: "POST",
        params,
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    );
    createdId = extractCreatedId(response);
  }

  if (scheduled) {
    return {
      id: createdId,
      schedule_time: scheduled.isoUtc,
    };
  }
  return { id: createdId };
}

export function registerFbCreatePost(server: McpServer): void {
  server.registerTool(
    "fb_create_post",
    {
      description: "Publish or schedule a text, link, image or video post on a Facebook Page.",
      inputSchema: z.strictObject({
        page_id: z
          .string()
          .min(1)
          .describe("Target Facebook Page's Meta Page id from list_accounts"),
        kind: z
          .enum(["text", "link", "images", "video"])
          .describe("Kind of Facebook post to create: text, link, images or video"),
        message: z
          .string()
          .optional()
          .describe(
            "Post text (required for text; optional for link, images and video; sent as description on video)",
          ),
        link: z
          .string()
          .optional()
          .describe("Public URL for a link post (required for link; not allowed for other kinds)"),
        media: z
          .array(z.string())
          .optional()
          .describe(
            "Upload media ids or public https:// URLs (one or more for images, exactly one for video; not allowed for text or link)",
          ),
        schedule_time: z
          .string()
          .optional()
          .describe(
            "Optional ISO 8601 publish time with a UTC offset or Z, 10 minutes to 30 days ahead",
          ),
      }),
    },
    toolHandler(async (args: FbCreatePostArgs) => fbCreatePost(args)),
  );
}
