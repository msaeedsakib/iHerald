import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  GRAPH_API_BASE,
  GraphError,
  graph,
  graphRequest,
  TOOL_TIMEOUT_MS,
} from "../../meta/graph";
import { resolvePage } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

const DEFAULT_LIMIT = 25;
const MIN_LIMIT = 1;
const MAX_LIMIT = 100;
const POST_FIELDS = "id,message,created_time,scheduled_publish_time,permalink_url";

export type FbListPostsArgs = {
  page_id: string;
  limit?: number;
  after?: string;
};

export type FbListPostsResult = {
  scheduled: Record<string, unknown>[];
  published: Record<string, unknown>[];
  after?: string;
};

type MetaPostsResponse = {
  data?: unknown;
  paging?: {
    cursors?: {
      before?: unknown;
      after?: unknown;
    };
    next?: unknown;
  };
};

function parsePostItems(data: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data)) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }
  return data.filter(
    (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
  );
}

async function fetchScheduledPosts(
  pageId: string,
  pageToken: string,
): Promise<Record<string, unknown>[]> {
  const firstUrl = new URL(`${encodeURIComponent(pageId)}/scheduled_posts`, GRAPH_API_BASE);
  firstUrl.searchParams.set("access_token", pageToken);
  firstUrl.searchParams.set("fields", POST_FIELDS);

  const posts: Record<string, unknown>[] = [];
  let nextUrl: string | URL | null = firstUrl;

  while (nextUrl) {
    const currentUrl: string | URL = nextUrl;
    const payload: MetaPostsResponse = await graphRequest<MetaPostsResponse>(currentUrl, {
      method: "GET",
      signal: AbortSignal.timeout(TOOL_TIMEOUT_MS),
    });

    posts.push(...parsePostItems(payload.data));

    const next: unknown = payload.paging?.next;
    nextUrl = typeof next === "string" && next.length > 0 ? next : null;
  }

  return posts;
}

export async function fbListPosts(args: FbListPostsArgs): Promise<FbListPostsResult> {
  const pageId = args.page_id.trim();
  if (pageId.length === 0) {
    throw new ToolError("page_id is required");
  }

  const limit = args.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > MAX_LIMIT) {
    throw new ToolError("limit must be a whole number from 1 to 100");
  }

  const afterParam = args.after !== undefined && args.after.length > 0 ? args.after : undefined;

  const resolved = await resolvePage(pageId);

  const [scheduled, publishedResponse] = await Promise.all([
    fetchScheduledPosts(resolved.pageId, resolved.pageToken),
    graph<MetaPostsResponse>(
      resolved.pageToken,
      `${encodeURIComponent(resolved.pageId)}/published_posts`,
      {
        method: "GET",
        params: {
          fields: POST_FIELDS,
          limit,
          after: afterParam,
        },
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    ),
  ]);

  const published = parsePostItems(publishedResponse.data);
  const hasNext =
    typeof publishedResponse.paging?.next === "string" &&
    publishedResponse.paging.next.length > 0;
  const nextAfter = publishedResponse.paging?.cursors?.after;

  const result: FbListPostsResult = {
    scheduled,
    published,
  };

  if (hasNext && typeof nextAfter === "string" && nextAfter.length > 0) {
    result.after = nextAfter;
  }

  return result;
}

export function registerFbListPosts(server: McpServer): void {
  server.registerTool(
    "fb_list_posts",
    {
      description:
        "List a Facebook Page's scheduled posts and published posts, using Meta's own field names.",
      inputSchema: {
        page_id: z
          .string()
          .min(1)
          .describe("Target Facebook Page's Meta Page id from list_accounts"),
        limit: z
          .number()
          .int()
          .min(MIN_LIMIT)
          .max(MAX_LIMIT)
          .optional()
          .describe("Maximum number of published posts to return (1 to 100, default 25)"),
        after: z
          .string()
          .optional()
          .describe("Meta paging cursor for the next page of published posts"),
      },
    },
    toolHandler(async (args: FbListPostsArgs) => fbListPosts(args)),
  );
}
