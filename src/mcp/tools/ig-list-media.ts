import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GraphError, graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { resolveInstagram } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

const DEFAULT_LIMIT = 25;
const MIN_LIMIT = 1;
const MAX_LIMIT = 100;
const IG_MEDIA_FIELDS =
  "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count";

export type IgListMediaArgs = {
  instagram_account_id: string;
  limit?: number;
  after?: string;
};

export type IgListMediaResult = {
  media: Record<string, unknown>[];
  after?: string;
};

type MetaMediaResponse = {
  data?: unknown;
  paging?: {
    cursors?: {
      before?: unknown;
      after?: unknown;
    };
    next?: unknown;
  };
};

function parseMediaItems(data: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data)) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }
  return data.filter(
    (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
  );
}

export async function igListMedia(args: IgListMediaArgs): Promise<IgListMediaResult> {
  const igUserId = args.instagram_account_id.trim();
  if (igUserId.length === 0) {
    throw new ToolError("instagram_account_id is required");
  }

  const limit = args.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > MAX_LIMIT) {
    throw new ToolError("limit must be a whole number from 1 to 100");
  }

  const afterParam = args.after !== undefined && args.after.length > 0 ? args.after : undefined;

  const resolved = await resolveInstagram(igUserId);

  const response = await graph<MetaMediaResponse>(
    resolved.pageToken,
    `${encodeURIComponent(resolved.igUserId)}/media`,
    {
      method: "GET",
      params: {
        fields: IG_MEDIA_FIELDS,
        limit,
        after: afterParam,
      },
      timeoutMs: TOOL_TIMEOUT_MS,
    },
  );

  const media = parseMediaItems(response.data);
  const hasNext = typeof response.paging?.next === "string" && response.paging.next.length > 0;
  const nextAfter = response.paging?.cursors?.after;

  const result: IgListMediaResult = { media };

  if (hasNext && typeof nextAfter === "string" && nextAfter.length > 0) {
    result.after = nextAfter;
  }

  return result;
}

export function registerIgListMedia(server: McpServer): void {
  server.registerTool(
    "ig_list_media",
    {
      description: "List recent posts on a linked Instagram account, using Meta's own field names.",
      inputSchema: {
        instagram_account_id: z
          .string()
          .min(1)
          .describe("Target Instagram user id from list_accounts"),
        limit: z
          .number()
          .int()
          .min(MIN_LIMIT)
          .max(MAX_LIMIT)
          .optional()
          .describe("Maximum number of Instagram posts to return (1 to 100, default 25)"),
        after: z
          .string()
          .optional()
          .describe("Meta paging cursor for the next page"),
      },
    },
    toolHandler(async (args: IgListMediaArgs) => igListMedia(args)),
  );
}
