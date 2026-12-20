import { GRAPH_API_BASE, GraphError, graphRequest } from "./graph";

export type MetaPage = {
  id: string;
  name: string;
  access_token: string;
  instagram_business_account?: {
    id: string;
    username: string;
  };
};

type AccountsResponse = {
  data?: unknown;
  paging?: {
    next?: unknown;
  };
};

const ACCOUNT_FIELDS = "id,name,access_token,instagram_business_account{id,username}";

function toMetaPage(item: unknown): MetaPage | null {
  if (typeof item !== "object" || item === null) {
    return null;
  }
  const record = item as Record<string, unknown>;
  if (
    typeof record.id !== "string" ||
    typeof record.name !== "string" ||
    typeof record.access_token !== "string"
  ) {
    return null;
  }

  const page: MetaPage = {
    id: record.id,
    name: record.name,
    access_token: record.access_token,
  };

  const ig = record.instagram_business_account;
  if (typeof ig === "object" && ig !== null) {
    const igRecord = ig as Record<string, unknown>;
    if (typeof igRecord.id === "string" && typeof igRecord.username === "string") {
      page.instagram_business_account = {
        id: igRecord.id,
        username: igRecord.username,
      };
    }
  }

  return page;
}

export async function fetchAccounts(token: string, timeoutMs: number): Promise<MetaPage[]> {
  const signal = AbortSignal.timeout(timeoutMs);
  const firstUrl = new URL("me/accounts", GRAPH_API_BASE);
  firstUrl.searchParams.set("access_token", token);
  firstUrl.searchParams.set("fields", ACCOUNT_FIELDS);

  const pages: MetaPage[] = [];
  let nextUrl: string | URL | null = firstUrl;

  while (nextUrl) {
    const currentUrl: string | URL = nextUrl;
    const payload: AccountsResponse = await graphRequest<AccountsResponse>(currentUrl, {
      method: "GET",
      signal,
    });

    if (!Array.isArray(payload.data)) {
      throw new GraphError("unreachable", "Could not reach Meta");
    }

    for (const item of payload.data) {
      const page = toMetaPage(item);
      if (page) {
        pages.push(page);
      }
    }

    const next: unknown = payload.paging?.next;
    nextUrl = typeof next === "string" && next.length > 0 ? next : null;
  }

  return pages;
}
