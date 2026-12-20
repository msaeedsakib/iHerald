import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerListAccounts } from "./list-accounts";

export function registerTools(server: McpServer): void {
  registerListAccounts(server);
}
