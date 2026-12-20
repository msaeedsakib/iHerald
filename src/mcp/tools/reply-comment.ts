import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { accountTarget, resolveAccount } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

export type ReplyCommentArgs = {
  page_id?: string;
  instagram_account_id?: string;
  comment_id: string;
  message: string;
};

export async function replyComment(args: ReplyCommentArgs): Promise<Record<string, unknown>> {
  const target = accountTarget(args);

  const commentId = typeof args.comment_id === "string" ? args.comment_id.trim() : "";
  if (commentId.length === 0) {
    throw new ToolError("comment_id is required");
  }

  const message = typeof args.message === "string" ? args.message : "";
  if (message.trim().length === 0) {
    throw new ToolError("message is required");
  }

  const resolved = await resolveAccount(target);
  const edge = resolved.kind === "page" ? "comments" : "replies";

  return graph<Record<string, unknown>>(
    resolved.pageToken,
    `${encodeURIComponent(commentId)}/${edge}`,
    {
      method: "POST",
      params: { message },
      timeoutMs: TOOL_TIMEOUT_MS,
    },
  );
}

export function registerReplyComment(server: McpServer): void {
  server.registerTool(
    "reply_comment",
    {
      description:
        "Reply to a comment on a Facebook Page post or Instagram post as the Page or Instagram account.",
      inputSchema: {
        page_id: z
          .string()
          .optional()
          .describe(
            "Owning Meta Page id from list_accounts for a Facebook comment (give exactly one of page_id and instagram_account_id)",
          ),
        instagram_account_id: z
          .string()
          .optional()
          .describe(
            "Owning Instagram user id from list_accounts for an Instagram comment (give exactly one of page_id and instagram_account_id)",
          ),
        comment_id: z.string().describe("Comment id to reply to"),
        message: z.string().describe("Reply text posted as the Page or Instagram account"),
      },
    },
    toolHandler(async (args: ReplyCommentArgs) => replyComment(args)),
  );
}
