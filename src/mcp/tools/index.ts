import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerCreateUpload } from "./create-upload";
import { registerFbListPosts } from "./fb-list-posts";
import { registerListAccounts } from "./list-accounts";

export function registerTools(server: McpServer): void {
  registerListAccounts(server);
  registerFbListPosts(server);
  registerCreateUpload(server);
}
