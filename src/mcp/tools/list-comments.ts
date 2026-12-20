import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GraphError, graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { accountTarget, resolveAccount } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

const DEFAULT_LIMIT = 25;
const MIN_LIMIT = 1;
const FB_MAX_LIMIT = 100;
const IG_MAX_LIMIT = 50;
const FB_COMMENT_FIELDS =
  "id,message,created_time,from,is_hidden,comment_count,comments{id,message,created_time,from,is_hidden}";
const IG_COMMENT_FIELDS =
  "id,text,timestamp,username,hidden,replies{id,text,timestamp,username,hidden}";

export type ListCommentsArgs = {
  page_id?: string;
  instagram_account_id?: string;
  post_id: string;
  limit?: number;
  after?: string;
};

export type ListCommentsResult = {
  comments: Record<string, unknown>[];
  after?: string;
};

type MetaCommentsResponse = {
  data?: unknown;
  paging?: {
    cursors?: {
      before?: unknown;
      after?: unknown;
    };
    next?: unknown;
  };
};

function parseCommentItems(data: unknown): Record<string, unknown>[] {
  if (!Array.isArray(data)) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }
  return data.filter(
    (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
  );
}

export async function listComments(args: ListCommentsArgs): Promise<ListCommentsResult> {
  const target = accountTarget(args);

  const postId = typeof args.post_id === "string" ? args.post_id.trim() : "";
  if (postId.length === 0) {
    throw new ToolError("post_id is required");
  }

  const maxLimit = target.kind === "page" ? FB_MAX_LIMIT : IG_MAX_LIMIT;
  const limit = args.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < MIN_LIMIT || limit > maxLimit) {
    throw new ToolError(`limit must be a whole number from 1 to ${maxLimit}`);
  }

  const afterParam = args.after !== undefined && args.after.length > 0 ? args.after : undefined;

  const resolved = await resolveAccount(target);

  const params: Record<string, string | number | boolean | undefined> =
    resolved.kind === "page"
      ? {
          filter: "toplevel",
          fields: FB_COMMENT_FIELDS,
          limit,
          after: afterParam,
        }
      : {
          fields: IG_COMMENT_FIELDS,
          limit,
          after: afterParam,
        };

  const response = await graph<MetaCommentsResponse>(
    resolved.pageToken,
    `${encodeURIComponent(postId)}/comments`,
    {
      method: "GET",
      params,
      timeoutMs: TOOL_TIMEOUT_MS,
    },
  );

  const comments = parseCommentItems(response.data);
  const hasNext = typeof response.paging?.next === "string" && response.paging.next.length > 0;
  const nextAfter = response.paging?.cursors?.after;

  const result: ListCommentsResult = { comments };

  if (hasNext && typeof nextAfter === "string" && nextAfter.length > 0) {
    result.after = nextAfter;
  }

  return result;
}

export function registerListComments(server: McpServer): void {
  server.registerTool(
    "list_comments",
    {
      description:
        "List top-level comments, their replies and hidden status on a Facebook Page post or Instagram post, using Meta's own field names.",
      inputSchema: {
        page_id: z
          .string()
          .optional()
          .describe(
            "Owning Meta Page id from list_accounts for a Facebook Page post (give exactly one of page_id and instagram_account_id)",
          ),
        instagram_account_id: z
          .string()
          .optional()
          .describe(
            "Owning Instagram user id from list_accounts for an Instagram post (give exactly one of page_id and instagram_account_id)",
          ),
        post_id: z
          .string()
          .describe("Facebook post id or Instagram media id whose comments to read"),
        limit: z
          .number()
          .int()
          .min(MIN_LIMIT)
          .max(FB_MAX_LIMIT)
          .optional()
          .describe(
            "Maximum number of top-level comments to return (1 to 100 for Facebook or 1 to 50 for Instagram, default 25)",
          ),
        after: z
          .string()
          .optional()
          .describe("Meta paging cursor for the next page of top-level comments"),
      },
    },
    toolHandler(async (args: ListCommentsArgs) => listComments(args)),
  );
}
