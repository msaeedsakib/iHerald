import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { resolvePage } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

export type FbDeletePostArgs = {
  page_id: string;
  post_id: string;
};

export type FbDeletePostResult = {
  id: string;
  ok: true;
};

export async function fbDeletePost(args: FbDeletePostArgs): Promise<FbDeletePostResult> {
  const pageId = typeof args.page_id === "string" ? args.page_id.trim() : "";
  if (pageId.length === 0) {
    throw new ToolError("page_id is required");
  }

  const postId = typeof args.post_id === "string" ? args.post_id.trim() : "";
  if (postId.length === 0) {
    throw new ToolError("post_id is required");
  }
  if (postId === "." || postId === "..") {
    throw new ToolError("Invalid post_id");
  }

  const resolved = await resolvePage(pageId);

  await graph<unknown>(resolved.pageToken, encodeURIComponent(postId), {
    method: "DELETE",
    timeoutMs: TOOL_TIMEOUT_MS,
  });

  return { id: postId, ok: true };
}

export function registerFbDeletePost(server: McpServer): void {
  server.registerTool(
    "fb_delete_post",
    {
      description: "Delete a Facebook Page post.",
      inputSchema: {
        page_id: z
          .string()
          .min(1)
          .describe("Owning Facebook Page's Meta Page id from list_accounts"),
        post_id: z.string().min(1).describe("Facebook post id to delete"),
      },
    },
    toolHandler(async (args: FbDeletePostArgs) => fbDeletePost(args)),
  );
}
