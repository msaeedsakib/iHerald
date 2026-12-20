import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listBusinesses } from "../../businesses/store";
import { fetchAccounts } from "../../meta/accounts";
import { GraphError, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { cacheGeneration, storeAccounts } from "../../meta/page-cache";
import { toolHandler } from "../result";

export type ListAccountsInstagram = {
  id: string;
  username: string;
};

export type ListAccountsPage = {
  id: string;
  name: string;
  instagram: ListAccountsInstagram | null;
};

export type ListAccountsBusiness = {
  name: string;
  pages: ListAccountsPage[];
  error?: string;
};

export type ListAccountsResult = {
  businesses: ListAccountsBusiness[];
};

export async function listAccounts(): Promise<ListAccountsResult> {
  const saved = listBusinesses();
  if (saved.length === 0) {
    return { businesses: [] };
  }

  const generation = cacheGeneration();
  const businesses = await Promise.all(
    saved.map(async (business): Promise<ListAccountsBusiness> => {
      try {
        const pages = await fetchAccounts(business.token, TOOL_TIMEOUT_MS);
        storeAccounts(business.id, pages, generation);
        return {
          name: business.name,
          pages: pages.map((page) => ({
            id: page.id,
            name: page.name,
            instagram: page.instagram_business_account
              ? {
                  id: page.instagram_business_account.id,
                  username: page.instagram_business_account.username,
                }
              : null,
          })),
        };
      } catch (error) {
        if (error instanceof GraphError && error.kind === "meta") {
          return {
            name: business.name,
            pages: [],
            error: `Meta rejected the token: ${error.message}`,
          };
        }
        return {
          name: business.name,
          pages: [],
          error: "Could not reach Meta",
        };
      }
    }),
  );

  return { businesses };
}

export function registerListAccounts(server: McpServer): void {
  server.registerTool(
    "list_accounts",
    {
      description:
        "List every saved business with its Facebook Pages and linked Instagram accounts, read live from Meta.",
    },
    toolHandler(async () => listAccounts()),
  );
}
