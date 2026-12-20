import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { accountTarget, resolveAccount } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

export type ModerateCommentAction = "hide" | "unhide" | "delete";

export type ModerateCommentArgs = {
  page_id?: string;
  instagram_account_id?: string;
  comment_id: string;
  action: string;
};

export type ModerateCommentResult = {
  id: string;
  ok: true;
};

export async function moderateComment(args: ModerateCommentArgs): Promise<ModerateCommentResult> {
  const target = accountTarget(args);

  const commentId = typeof args.comment_id === "string" ? args.comment_id.trim() : "";
  if (commentId.length === 0) {
    throw new ToolError("comment_id is required");
  }

  if (args.action !== "hide" && args.action !== "unhide" && args.action !== "delete") {
    throw new ToolError("action must be hide, unhide or delete");
  }

  const resolved = await resolveAccount(target);

  if (args.action === "delete") {
    await graph<unknown>(resolved.pageToken, encodeURIComponent(commentId), {
      method: "DELETE",
      timeoutMs: TOOL_TIMEOUT_MS,
    });
  } else {
    const hideFlag = args.action === "hide";
    const params = resolved.kind === "page" ? { is_hidden: hideFlag } : { hide: hideFlag };
    await graph<unknown>(resolved.pageToken, encodeURIComponent(commentId), {
      method: "POST",
      params,
      timeoutMs: TOOL_TIMEOUT_MS,
    });
  }

  return { id: commentId, ok: true };
}

export function registerModerateComment(server: McpServer): void {
  server.registerTool(
    "moderate_comment",
    {
      description: "Hide, unhide or delete a comment on a Facebook Page post or Instagram post.",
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
        comment_id: z.string().describe("Comment id to moderate"),
        action: z
          .enum(["hide", "unhide", "delete"])
          .describe("Moderation action to apply: hide, unhide or delete"),
      },
    },
    toolHandler(async (args: ModerateCommentArgs) => moderateComment(args)),
  );
}
