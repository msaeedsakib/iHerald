import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerCreateUpload } from "./create-upload";
import { registerFbCreatePost } from "./fb-create-post";
import { registerFbDeletePost } from "./fb-delete-post";
import { registerFbListPosts } from "./fb-list-posts";
import { registerFbUpdatePost } from "./fb-update-post";
import { registerGetInsights } from "./get-insights";
import { registerIgListMedia } from "./ig-list-media";
import { registerIgPublish } from "./ig-publish";
import { registerListAccounts } from "./list-accounts";
import { registerListComments } from "./list-comments";
import { registerModerateComment } from "./moderate-comment";
import { registerReplyComment } from "./reply-comment";

export function registerTools(server: McpServer): void {
  registerListAccounts(server);
  registerFbListPosts(server);
  registerCreateUpload(server);
  registerFbUpdatePost(server);
  registerFbDeletePost(server);
  registerGetInsights(server);
  registerIgListMedia(server);
  registerIgPublish(server);
  registerListComments(server);
  registerReplyComment(server);
  registerModerateComment(server);
  registerFbCreatePost(server);
}
