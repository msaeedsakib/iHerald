import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerCreateUpload } from "./create-upload";
import { registerFbDeletePost } from "./fb-delete-post";
import { registerFbListPosts } from "./fb-list-posts";
import { registerFbUpdatePost } from "./fb-update-post";
import { registerGetInsights } from "./get-insights";
import { registerListAccounts } from "./list-accounts";

export function registerTools(server: McpServer): void {
  registerListAccounts(server);
  registerFbListPosts(server);
  registerCreateUpload(server);
  registerFbUpdatePost(server);
  registerFbDeletePost(server);
  registerGetInsights(server);
}
