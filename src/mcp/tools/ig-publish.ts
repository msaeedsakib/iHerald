import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveMediaItems, type ResolvedMedia } from "../../media/items";
import { GraphError, graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { resolveInstagram } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

export const IG_PUBLISH_TYPES = ["image", "carousel", "reel", "story"] as const;
export type IgPublishType = (typeof IG_PUBLISH_TYPES)[number];

const POLL_INTERVAL_MS = 5_000;
const VIDEO_POLL_TIMEOUT_MS = 5 * 60 * 1000;
const MIN_CAROUSEL_ITEMS = 2;
const MAX_CAROUSEL_ITEMS = 20;

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const VIDEO_EXTENSIONS = new Set([".mp4", ".mov"]);

export type IgPublishArgs = {
  instagram_account_id: string;
  type: string;
  media: string[];
  caption?: string;
};

export type IgPublishResult = {
  media_id: string;
  permalink: string | null;
};

export type IgPublishOptions = {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

type ClassifiedMedia = {
  url: string;
  kind: "image" | "video";
  label: string;
};

type PendingVideo = {
  containerId: string;
  label: string;
};

type MetaIdResponse = {
  id?: unknown;
};

type MetaContainerStatusResponse = {
  status_code?: unknown;
  status?: unknown;
  error_message?: unknown;
};

type MetaPermalinkResponse = {
  permalink?: unknown;
};

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isIgPublishType(value: string): value is IgPublishType {
  return (IG_PUBLISH_TYPES as readonly string[]).includes(value);
}

async function detectKindFromHead(url: string): Promise<"image" | "video" | null> {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      signal: AbortSignal.timeout(TOOL_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }
    const rawType = response.headers.get("content-type");
    if (!rawType) {
      return null;
    }
    const mime = rawType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (mime.startsWith("image/")) {
      return "image";
    }
    if (mime.startsWith("video/")) {
      return "video";
    }
    return null;
  } catch {
    return null;
  }
}

function detectKindFromExtension(url: string): "image" | "video" | null {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    const lastSegment = pathname.slice(pathname.lastIndexOf("/") + 1);
    const dotIndex = lastSegment.lastIndexOf(".");
    if (dotIndex === -1) {
      return null;
    }
    const ext = lastSegment.slice(dotIndex);
    if (IMAGE_EXTENSIONS.has(ext)) {
      return "image";
    }
    if (VIDEO_EXTENSIONS.has(ext)) {
      return "video";
    }
    return null;
  } catch {
    return null;
  }
}

async function classifyMediaItems(
  type: IgPublishType,
  rawItems: string[],
  resolved: ResolvedMedia[],
): Promise<ClassifiedMedia[]> {
  if (type === "image") {
    const item = resolved[0]!;
    if (item.source === "upload" && item.kind === "video") {
      throw new ToolError("image requires an image media item, not a video");
    }
    return [{ url: item.url, kind: "image", label: rawItems[0]! }];
  }

  if (type === "reel") {
    const item = resolved[0]!;
    if (item.source === "upload" && item.kind === "image") {
      throw new ToolError("reel requires a video media item, not an image");
    }
    return [{ url: item.url, kind: "video", label: rawItems[0]! }];
  }

  const kinds = await Promise.all(
    resolved.map(async (item): Promise<"image" | "video" | null> => {
      if (item.source === "upload") {
        return item.kind === "video" ? "video" : "image";
      }
      const fromHead = await detectKindFromHead(item.url);
      if (fromHead !== null) {
        return fromHead;
      }
      return detectKindFromExtension(item.url);
    }),
  );

  const classified: ClassifiedMedia[] = [];
  for (let i = 0; i < resolved.length; i += 1) {
    const item = resolved[i]!;
    const kind = kinds[i];
    if (kind === null || kind === undefined) {
      throw new ToolError(`Cannot tell whether ${item.url} is an image or a video`);
    }
    classified.push({
      url: item.url,
      kind,
      label: rawItems[i]!,
    });
  }
  return classified;
}

async function createContainer(
  igUserId: string,
  pageToken: string,
  params: Record<string, string | number | boolean | undefined>,
): Promise<string> {
  const response = await graph<MetaIdResponse>(
    pageToken,
    `${encodeURIComponent(igUserId)}/media`,
    {
      method: "POST",
      params,
      timeoutMs: TOOL_TIMEOUT_MS,
    },
  );
  if (typeof response.id !== "string" || response.id.length === 0) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }
  return response.id;
}

async function waitForVideoContainers(
  containers: PendingVideo[],
  pageToken: string,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
): Promise<void> {
  if (containers.length === 0) {
    return;
  }

  const deadline = now() + VIDEO_POLL_TIMEOUT_MS;
  let pending = [...containers];

  while (pending.length > 0) {
    const stillPending: PendingVideo[] = [];

    for (const item of pending) {
      const statusRes = await graph<MetaContainerStatusResponse>(
        pageToken,
        encodeURIComponent(item.containerId),
        {
          method: "GET",
          params: { fields: "status_code,status" },
          timeoutMs: TOOL_TIMEOUT_MS,
        },
      );

      const statusCode =
        typeof statusRes.status_code === "string" ? statusRes.status_code.toUpperCase() : "";

      if (statusCode === "FINISHED" || statusCode === "PUBLISHED") {
        continue;
      }

      if (statusCode === "ERROR" || statusCode === "EXPIRED") {
        const details: string[] = [];
        if (
          (typeof statusRes.status === "string" && statusRes.status.trim().length > 0) ||
          typeof statusRes.status === "number"
        ) {
          details.push(String(statusRes.status).trim());
        }
        if (
          typeof statusRes.error_message === "string" &&
          statusRes.error_message.trim().length > 0
        ) {
          const msg = statusRes.error_message.trim();
          if (!details.includes(msg)) {
            details.push(msg);
          }
        }
        const detailSuffix = details.length > 0 ? `: ${details.join(", ")}` : "";
        throw new ToolError(
          `Meta failed to process video ${item.label} (${statusCode}${detailSuffix})`,
        );
      }

      stillPending.push(item);
    }

    pending = stillPending;
    if (pending.length === 0) {
      return;
    }

    const remaining = deadline - now();
    if (remaining <= 0) {
      const labels = pending.map((item) => item.label).join(", ");
      throw new ToolError(`Video processing timed out after 5 minutes for ${labels}`);
    }

    await sleep(Math.min(POLL_INTERVAL_MS, remaining));
  }
}

export async function igPublish(
  args: IgPublishArgs,
  options?: IgPublishOptions,
): Promise<IgPublishResult> {
  const igUserId =
    typeof args.instagram_account_id === "string" ? args.instagram_account_id.trim() : "";
  if (igUserId.length === 0) {
    throw new ToolError("instagram_account_id is required");
  }

  if (typeof args.type !== "string" || !isIgPublishType(args.type)) {
    throw new ToolError("type must be one of image, carousel, reel, story");
  }
  const type = args.type;

  if (!Array.isArray(args.media)) {
    throw new ToolError("media must be a list of upload media ids or https:// URLs");
  }

  if (type === "story" && args.caption !== undefined) {
    throw new ToolError("story does not accept a caption");
  }

  if (type === "carousel") {
    if (args.media.length < MIN_CAROUSEL_ITEMS || args.media.length > MAX_CAROUSEL_ITEMS) {
      throw new ToolError("carousel requires 2 to 20 media items");
    }
  } else if (args.media.length !== 1) {
    throw new ToolError(`${type} requires exactly 1 media item`);
  }

  const now = options?.now ?? Date.now;
  const sleep = options?.sleep ?? defaultSleep;

  const resolvedMedia = await resolveMediaItems(args.media, "instagram", { now });
  const items = await classifyMediaItems(type, args.media, resolvedMedia);

  const resolvedAccount = await resolveInstagram(igUserId, { now });
  const { igUserId: targetIgUserId, pageToken } = resolvedAccount;

  let creationId: string;

  if (type === "image") {
    creationId = await createContainer(targetIgUserId, pageToken, {
      image_url: items[0]!.url,
      caption: args.caption,
    });
  } else if (type === "reel") {
    creationId = await createContainer(targetIgUserId, pageToken, {
      media_type: "REELS",
      video_url: items[0]!.url,
      caption: args.caption,
    });
    await waitForVideoContainers(
      [{ containerId: creationId, label: items[0]!.label }],
      pageToken,
      now,
      sleep,
    );
  } else if (type === "story") {
    const item = items[0]!;
    creationId = await createContainer(
      targetIgUserId,
      pageToken,
      item.kind === "video"
        ? { media_type: "STORIES", video_url: item.url }
        : { media_type: "STORIES", image_url: item.url },
    );
    if (item.kind === "video") {
      await waitForVideoContainers(
        [{ containerId: creationId, label: item.label }],
        pageToken,
        now,
        sleep,
      );
    }
  } else {
    const childIds: string[] = [];
    const videoChildren: PendingVideo[] = [];

    for (const item of items) {
      const childId = await createContainer(
        targetIgUserId,
        pageToken,
        item.kind === "video"
          ? { is_carousel_item: true, media_type: "VIDEO", video_url: item.url }
          : { is_carousel_item: true, image_url: item.url },
      );
      childIds.push(childId);
      if (item.kind === "video") {
        videoChildren.push({ containerId: childId, label: item.label });
      }
    }

    await waitForVideoContainers(videoChildren, pageToken, now, sleep);

    creationId = await createContainer(targetIgUserId, pageToken, {
      media_type: "CAROUSEL",
      children: childIds.join(","),
      caption: args.caption,
    });
  }

  const published = await graph<MetaIdResponse>(
    pageToken,
    `${encodeURIComponent(targetIgUserId)}/media_publish`,
    {
      method: "POST",
      params: { creation_id: creationId },
      timeoutMs: TOOL_TIMEOUT_MS,
    },
  );

  if (typeof published.id !== "string" || published.id.length === 0) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }

  let permalink: string | null = null;
  try {
    const mediaDetails = await graph<MetaPermalinkResponse>(
      pageToken,
      encodeURIComponent(published.id),
      {
        method: "GET",
        params: { fields: "permalink" },
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    );
    if (typeof mediaDetails.permalink === "string" && mediaDetails.permalink.length > 0) {
      permalink = mediaDetails.permalink;
    }
  } catch {
    permalink = null;
  }

  return {
    media_id: published.id,
    permalink,
  };
}

export function registerIgPublish(server: McpServer): void {
  server.registerTool(
    "ig_publish",
    {
      description:
        "Publish an image, carousel, reel or story to a linked Instagram account. Waits up to 5 minutes for Meta to process any video and returns the media_id and permalink.",
      inputSchema: z.strictObject({
        instagram_account_id: z
          .string()
          .min(1)
          .describe("Target Instagram user id from list_accounts"),
        type: z
          .enum(IG_PUBLISH_TYPES)
          .describe("Kind of Instagram post to publish: image, carousel, reel or story"),
        media: z
          .array(z.string())
          .describe(
            "Media items as upload media ids or public https:// URLs: 1 image for image, 2 to 20 images or videos for carousel, 1 video for reel, 1 image or video for story",
          ),
        caption: z
          .string()
          .optional()
          .describe("Post caption. Optional for image, carousel and reel; not allowed for story."),
      }),
    },
    toolHandler(async (args: IgPublishArgs) => igPublish(args)),
  );
}
