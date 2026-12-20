import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { resolvePage } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

export type FbUpdatePostArgs = {
  page_id: string;
  post_id: string;
  message: string;
};

export type FbUpdatePostResult = {
  id: string;
  ok: true;
};

type MetaObjectMetadata = {
  metadata?: {
    type?: unknown;
  };
};

export async function fbUpdatePost(args: FbUpdatePostArgs): Promise<FbUpdatePostResult> {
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

  const message = typeof args.message === "string" ? args.message : "";
  if (message.trim().length === 0) {
    throw new ToolError("message is required");
  }

  const resolved = await resolvePage(pageId);
  const path = encodeURIComponent(postId);

  const meta = await graph<MetaObjectMetadata>(resolved.pageToken, path, {
    method: "GET",
    params: { metadata: 1 },
    timeoutMs: TOOL_TIMEOUT_MS,
  });

  const objectType = meta.metadata?.type;
  const isVideo = typeof objectType === "string" && objectType.toLowerCase() === "video";

  await graph<unknown>(resolved.pageToken, path, {
    method: "POST",
    params: isVideo ? { description: message } : { message },
    timeoutMs: TOOL_TIMEOUT_MS,
  });

  return { id: postId, ok: true };
}

export function registerFbUpdatePost(server: McpServer): void {
  server.registerTool(
    "fb_update_post",
    {
      description:
        "Update the text of a Facebook Page post made by this app (updates description for a video, or message for any other post).",
      inputSchema: {
        page_id: z
          .string()
          .min(1)
          .describe("Owning Facebook Page's Meta Page id from list_accounts"),
        post_id: z.string().min(1).describe("Facebook post id or video id to edit"),
        message: z
          .string()
          .min(1)
          .describe("Replacement post text (description for a video, message for anything else)"),
      },
    },
    toolHandler(async (args: FbUpdatePostArgs) => fbUpdatePost(args)),
  );
}
