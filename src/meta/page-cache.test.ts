import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { encryptToken } from "../lib/token-crypto";
import { ToolError } from "../mcp/result";
import { GraphError } from "./graph";
import {
  accountTarget,
  dropPageCache,
  resolveAccount,
  resolveInstagram,
  resolvePage,
} from "./page-cache";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  dropPageCache();
  db.delete(businesses).run();
});

function mockFetch(
  fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  globalThis.fetch = fn as typeof fetch;
}

function insertBusiness(name: string, token: string, createdAt: number): number {
  const inserted = db
    .insert(businesses)
    .values({
      name,
      tokenCiphertext: encryptToken(token),
      tokenHash: sha256Hex(token),
      tokenEnding: token.slice(-4),
      shieldColour: "#2A4B9B",
      createdAt,
    })
    .returning({ id: businesses.id })
    .get();
  return inserted.id;
}

describe("page cache and resolution", () => {
  test("a Page cached at 20:00 resolves at 20:04:59 without calling me/accounts, and at 20:05:00 triggers a refresh", async () => {
    const token = "EAACacheTtlToken_1111";
    const businessId = insertBusiness("Irixsoft", token, 1_000);

    let fetchCount = 0;
    mockFetch(async () => {
      fetchCount += 1;
      return Response.json({
        data: [
          {
            id: "page_1",
            name: "Irixsoft",
            access_token: fetchCount === 1 ? "page_tok_v1" : "page_tok_v2",
          },
        ],
      });
    });

    let currentMs = Date.parse("2026-12-20T20:00:00.000Z");
    const clock = { now: () => currentMs };

    const first = await resolvePage("page_1", clock);
    expect(first).toEqual({ businessId, pageId: "page_1", pageToken: "page_tok_v1" });
    expect(fetchCount).toBe(1);

    currentMs = Date.parse("2026-12-20T20:04:59.000Z");
    const cached = await resolvePage("page_1", clock);
    expect(cached).toEqual({ businessId, pageId: "page_1", pageToken: "page_tok_v1" });
    expect(fetchCount).toBe(1);

    currentMs = Date.parse("2026-12-20T20:05:00.000Z");
    const refreshed = await resolvePage("page_1", clock);
    expect(refreshed).toEqual({ businessId, pageId: "page_1", pageToken: "page_tok_v2" });
    expect(fetchCount).toBe(2);
  });

  test("a Page id missing from the cache refreshes every business once and resolves through the business that now reaches it", async () => {
    const token1 = "EAARefreshBiz1_1111";
    const token2 = "EAARefreshBiz2_2222";
    const biz1Id = insertBusiness("Irixsoft", token1, 1_000);
    const biz2Id = insertBusiness("KampusOne", token2, 2_000);

    let phase = 1;
    const callsByToken = new Map<string, number>();

    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const token = url.searchParams.get("access_token") ?? "";
      callsByToken.set(token, (callsByToken.get(token) ?? 0) + 1);

      if (token === token1) {
        return Response.json({
          data: [{ id: "page_1", name: "Irixsoft", access_token: "page_tok_1" }],
        });
      }
      if (token === token2) {
        return Response.json({
          data:
            phase === 1
              ? []
              : [{ id: "page_new", name: "KampusOne New", access_token: "page_tok_new" }],
        });
      }
      throw new Error(`Unexpected token: ${token}`);
    });

    const initial = await resolvePage("page_1");
    expect(initial).toEqual({ businessId: biz1Id, pageId: "page_1", pageToken: "page_tok_1" });
    expect(callsByToken.get(token1)).toBe(1);
    expect(callsByToken.get(token2)).toBe(1);

    phase = 2;
    const resolvedNew = await resolvePage("page_new");
    expect(resolvedNew).toEqual({
      businessId: biz2Id,
      pageId: "page_new",
      pageToken: "page_tok_new",
    });
    expect(callsByToken.get(token1)).toBe(2);
    expect(callsByToken.get(token2)).toBe(2);
  });

  test("when no business reaches the id and every business answered, the error is No business reaches <id>, and when the first and third of three businesses fail, the error is the first business's Meta error unchanged", async () => {
    const tokenA = "EAANotFoundA_1111";
    const tokenB = "EAANotFoundB_2222";
    insertBusiness("Alpha", tokenA, 1_000);
    insertBusiness("Beta", tokenB, 2_000);

    mockFetch(async () =>
      Response.json({
        data: [{ id: "page_other", name: "Other", access_token: "tok_other" }],
      }),
    );

    let caughtNotFound: unknown;
    try {
      await resolvePage("999");
    } catch (error) {
      caughtNotFound = error;
    }
    expect(caughtNotFound).toBeInstanceOf(ToolError);
    expect((caughtNotFound as ToolError).message).toBe("No business reaches 999");

    dropPageCache();
    db.delete(businesses).run();

    const firstToken = "EAAFailFirst_1111";
    const secondToken = "EAAOkSecond_2222";
    const thirdToken = "EAAFailThird_3333";

    insertBusiness("Third", thirdToken, 3_000);
    insertBusiness("First", firstToken, 1_000);
    insertBusiness("Second", secondToken, 2_000);

    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const token = url.searchParams.get("access_token");

      if (token === firstToken) {
        return new Response(
          JSON.stringify({
            error: {
              message: "Error validating access token: Session has expired.",
              code: 190,
              error_subcode: 463,
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }
      if (token === secondToken) {
        return Response.json({
          data: [{ id: "page_2", name: "Second", access_token: "tok_2" }],
        });
      }
      if (token === thirdToken) {
        return new Response(
          JSON.stringify({
            error: {
              message: "Application request limit reached",
              code: 4,
              error_subcode: 123,
            },
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected token: ${token}`);
    });

    let caughtMeta: unknown;
    try {
      await resolvePage("missing_id");
    } catch (error) {
      caughtMeta = error;
    }
    expect(caughtMeta).toBeInstanceOf(GraphError);
    const metaError = caughtMeta as GraphError;
    expect(metaError.kind).toBe("meta");
    expect(metaError.message).toBe("Error validating access token: Session has expired.");
    expect(metaError.code).toBe(190);
    expect(metaError.subcode).toBe(463);
  });

  test("a Page reached by two businesses resolves to the one with the earlier createdAt", async () => {
    const earlierToken = "EAAEarlierToken_1111";
    const laterToken = "EAALaterToken_2222";

    insertBusiness("LaterBiz", laterToken, 2_000);
    const earlierId = insertBusiness("EarlierBiz", earlierToken, 1_000);

    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const token = url.searchParams.get("access_token");
      if (token === earlierToken) {
        return Response.json({
          data: [{ id: "shared_page", name: "Shared", access_token: "earlier_page_tok" }],
        });
      }
      return Response.json({
        data: [{ id: "shared_page", name: "Shared", access_token: "later_page_tok" }],
      });
    });

    const first = await resolvePage("shared_page");
    expect(first).toEqual({
      businessId: earlierId,
      pageId: "shared_page",
      pageToken: "earlier_page_tok",
    });

    const fromCache = await resolvePage("shared_page");
    expect(fromCache).toEqual({
      businessId: earlierId,
      pageId: "shared_page",
      pageToken: "earlier_page_tok",
    });
  });

  test("a lookup whose me/accounts answer returns after dropPageCache() was called still resolves from that answer, but the answer is not cached, so the next lookup reads me/accounts again", async () => {
    const token = "EAADropRaceToken_1111";
    const businessId = insertBusiness("Irixsoft", token, 1_000);

    let fetchCount = 0;
    let releaseFirstFetch!: () => void;
    const firstFetchStarted = new Promise<void>((resolve) => {
      mockFetch(async () => {
        fetchCount += 1;
        if (fetchCount === 1) {
          resolve();
          await new Promise<void>((done) => {
            releaseFirstFetch = done;
          });
          return Response.json({
            data: [{ id: "page_race", name: "Race", access_token: "page_tok_first" }],
          });
        }
        return Response.json({
          data: [{ id: "page_race", name: "Race", access_token: "page_tok_second" }],
        });
      });
    });

    const pending = resolvePage("page_race");
    await firstFetchStarted;
    dropPageCache();
    releaseFirstFetch();

    const firstResult = await pending;
    expect(firstResult).toEqual({
      businessId,
      pageId: "page_race",
      pageToken: "page_tok_first",
    });
    expect(fetchCount).toBe(1);

    const nextResult = await resolvePage("page_race");
    expect(nextResult).toEqual({
      businessId,
      pageId: "page_race",
      pageToken: "page_tok_second",
    });
    expect(fetchCount).toBe(2);
  });

  test("an Instagram user id resolves to the Page token of the Page it is linked to", async () => {
    const token = "EAAIgToken_1111";
    const businessId = insertBusiness("Irixsoft", token, 1_000);

    let fetchCount = 0;
    mockFetch(async () => {
      fetchCount += 1;
      return Response.json({
        data: [
          {
            id: "page_ig_owner",
            name: "Irixsoft",
            access_token: "linked_page_tok",
            instagram_business_account: {
              id: "17841400123456789",
              username: "irixsoft",
            },
          },
        ],
      });
    });

    const resolved = await resolveInstagram("17841400123456789");
    expect(resolved).toEqual({
      businessId,
      igUserId: "17841400123456789",
      pageId: "page_ig_owner",
      pageToken: "linked_page_tok",
    });
    expect(fetchCount).toBe(1);

    const viaAccount = await resolveAccount(
      accountTarget({ instagram_account_id: "17841400123456789" }),
    );
    expect(viaAccount).toEqual({
      kind: "instagram",
      igUserId: "17841400123456789",
      pageId: "page_ig_owner",
      pageToken: "linked_page_tok",
    });
    expect(fetchCount).toBe(1);

    const pageViaAccount = await resolveAccount(accountTarget({ page_id: "page_ig_owner" }));
    expect(pageViaAccount).toEqual({
      kind: "page",
      pageId: "page_ig_owner",
      pageToken: "linked_page_tok",
    });
    expect(fetchCount).toBe(1);
  });

  test("accountTarget with both ids or with neither throws Give exactly one of page_id and instagram_account_id and makes no Meta call", () => {
    let fetchCalls = 0;
    mockFetch(async () => {
      fetchCalls += 1;
      return Response.json({ data: [] });
    });

    expect(() => accountTarget({})).toThrow(ToolError);
    expect(() => accountTarget({})).toThrow(
      "Give exactly one of page_id and instagram_account_id",
    );

    expect(() =>
      accountTarget({ page_id: "102938475610293", instagram_account_id: "17841400123456789" }),
    ).toThrow(ToolError);
    expect(() =>
      accountTarget({ page_id: "102938475610293", instagram_account_id: "17841400123456789" }),
    ).toThrow("Give exactly one of page_id and instagram_account_id");

    expect(accountTarget({ page_id: "102938475610293" })).toEqual({
      kind: "page",
      id: "102938475610293",
    });
    expect(accountTarget({ instagram_account_id: "17841400123456789" })).toEqual({
      kind: "instagram",
      id: "17841400123456789",
    });
    expect(fetchCalls).toBe(0);
  });
});
