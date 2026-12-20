import { listBusinesses } from "../businesses/store";
import { ToolError } from "../mcp/result";
import { fetchAccounts, type MetaPage } from "./accounts";
import { GraphError, TOOL_TIMEOUT_MS } from "./graph";

const PAGE_CACHE_TTL_MS = 5 * 60 * 1000;

export type PageCacheOptions = {
  now?: () => number;
};

export type ResolvedPage = {
  businessId: number;
  pageId: string;
  pageToken: string;
};

export type ResolvedInstagram = {
  businessId: number;
  igUserId: string;
  pageId: string;
  pageToken: string;
};

export type AccountTarget =
  | { kind: "page"; id: string }
  | { kind: "instagram"; id: string };

export type ResolvedAccount =
  | { kind: "page"; pageId: string; pageToken: string }
  | { kind: "instagram"; igUserId: string; pageId: string; pageToken: string };

type CacheEntry = {
  pages: MetaPage[];
  cachedAt: number;
};

type RefreshOutcome =
  | { ok: true; businessId: number; pages: MetaPage[] }
  | { ok: false; businessId: number; error: GraphError };

const cache = new Map<number, CacheEntry>();
let generation = 0;

export function cacheGeneration(): number {
  return generation;
}

export function dropPageCache(): void {
  cache.clear();
  generation += 1;
}

export function storeAccounts(
  businessId: number,
  pages: MetaPage[],
  expectedGeneration: number,
  options?: PageCacheOptions,
): void {
  if (expectedGeneration !== generation) {
    return;
  }
  const now = options?.now ?? Date.now;
  cache.set(businessId, {
    pages,
    cachedAt: now(),
  });
}

function findPage(businessId: number, pages: MetaPage[], pageId: string): ResolvedPage | null {
  for (const page of pages) {
    if (page.id === pageId) {
      return {
        businessId,
        pageId: page.id,
        pageToken: page.access_token,
      };
    }
  }
  return null;
}

function findInstagram(
  businessId: number,
  pages: MetaPage[],
  igUserId: string,
): ResolvedInstagram | null {
  for (const page of pages) {
    if (page.instagram_business_account?.id === igUserId) {
      return {
        businessId,
        igUserId: page.instagram_business_account.id,
        pageId: page.id,
        pageToken: page.access_token,
      };
    }
  }
  return null;
}

async function resolveWith<T>(
  id: string,
  match: (businessId: number, pages: MetaPage[]) => T | null,
  options?: PageCacheOptions,
): Promise<T> {
  const saved = listBusinesses();
  const now = options?.now ?? Date.now;
  const nowMs = now();

  for (const business of saved) {
    const entry = cache.get(business.id);
    if (!entry || nowMs - entry.cachedAt >= PAGE_CACHE_TTL_MS) {
      continue;
    }
    const found = match(business.id, entry.pages);
    if (found) {
      return found;
    }
  }

  const requestGeneration = cacheGeneration();
  const outcomes: RefreshOutcome[] = await Promise.all(
    saved.map(async (business): Promise<RefreshOutcome> => {
      try {
        const pages = await fetchAccounts(business.token, TOOL_TIMEOUT_MS);
        storeAccounts(business.id, pages, requestGeneration, options);
        return { ok: true, businessId: business.id, pages };
      } catch (error) {
        const graphError =
          error instanceof GraphError
            ? error
            : new GraphError("unreachable", "Could not reach Meta");
        return { ok: false, businessId: business.id, error: graphError };
      }
    }),
  );

  for (const outcome of outcomes) {
    if (!outcome.ok) {
      continue;
    }
    const found = match(outcome.businessId, outcome.pages);
    if (found) {
      return found;
    }
  }

  for (const outcome of outcomes) {
    if (!outcome.ok) {
      throw outcome.error;
    }
  }

  throw new ToolError(`No business reaches ${id}`);
}

export function resolvePage(
  pageId: string,
  options?: PageCacheOptions,
): Promise<ResolvedPage> {
  return resolveWith(pageId, (businessId, pages) => findPage(businessId, pages, pageId), options);
}

export function resolveInstagram(
  igUserId: string,
  options?: PageCacheOptions,
): Promise<ResolvedInstagram> {
  return resolveWith(
    igUserId,
    (businessId, pages) => findInstagram(businessId, pages, igUserId),
    options,
  );
}

export function accountTarget(args: {
  page_id?: string;
  instagram_account_id?: string;
}): AccountTarget {
  const hasPage = args.page_id !== undefined;
  const hasInstagram = args.instagram_account_id !== undefined;

  if (hasPage === hasInstagram) {
    throw new ToolError("Give exactly one of page_id and instagram_account_id");
  }

  if (hasPage) {
    const id = args.page_id!.trim();
    if (id.length === 0) {
      throw new ToolError("Give exactly one of page_id and instagram_account_id");
    }
    return { kind: "page", id };
  }

  const id = args.instagram_account_id!.trim();
  if (id.length === 0) {
    throw new ToolError("Give exactly one of page_id and instagram_account_id");
  }
  return { kind: "instagram", id };
}

export async function resolveAccount(
  target: AccountTarget,
  options?: PageCacheOptions,
): Promise<ResolvedAccount> {
  if (target.kind === "page") {
    const resolved = await resolvePage(target.id, options);
    return {
      kind: "page",
      pageId: resolved.pageId,
      pageToken: resolved.pageToken,
    };
  }

  const resolved = await resolveInstagram(target.id, options);
  return {
    kind: "instagram",
    igUserId: resolved.igUserId,
    pageId: resolved.pageId,
    pageToken: resolved.pageToken,
  };
}
