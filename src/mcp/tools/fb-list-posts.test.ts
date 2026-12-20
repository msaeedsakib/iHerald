import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { fbListPosts } from "./fb-list-posts";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  dropPageCache();
  db.delete(businesses).run();
  db.delete(accessKeys).run();
});

function mockFetch(
  fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  globalThis.fetch = fn as typeof fetch;
}

async function callFbListPostsViaMcp(
  key: string,
  args: Record<string, unknown>,
): Promise<{
  isError?: boolean;
  text: string;
}> {
  const response = await handleMcpRequest(
    new Request("https://iherald.test/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "fb_list_posts", arguments: args },
      }),
    }),
  );

  expect(response.status).toBe(200);
  const raw = await response.text();
  const dataLines = raw
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim())
    .filter((line) => line.length > 0);
  const rpc = JSON.parse(dataLines[dataLines.length - 1]!) as {
    result: {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
  };

  return {
    isError: rpc.result.isError,
    text: rpc.result.content[0]!.text,
  };
}

describe("fb_list_posts", () => {
  test("limit 0 and 101 are refused with no Meta call, limit 1 and 100 are sent as given, no limit sends 25, after is forwarded, and after is returned only when Meta's answer has a next page", async () => {
    const key = "ihk_FbListPostsTestKey0000000001";
    db.insert(accessKeys)
      .values({
        name: "Test Agent",
        keyHash: sha256Hex(key),
        createdAt: Date.now(),
        lastUsedAt: null,
      })
      .run();

    const bizToken = "EAAFbListPostsBizToken_9999";
    db.insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(bizToken),
        tokenHash: sha256Hex(bizToken),
        tokenEnding: "9999",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .run();

    const publishedRequests: URL[] = [];
    let metaCalls = 0;
    let publishedHasNext = true;

    mockFetch(async (input) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAAPageToken_fb_list",
            },
          ],
        });
      }

      if (url.pathname === "/v27.0/102938475610293/scheduled_posts") {
        expect(url.searchParams.get("access_token")).toBe("EAAPageToken_fb_list");
        if (url.searchParams.get("after") === "sched_cursor_2") {
          return Response.json({
            data: [
              {
                id: "102938475610293_sched_2",
                message: "Second scheduled post",
                created_time: "2026-12-20T18:00:00+0000",
                scheduled_publish_time: 1798275600,
              },
            ],
          });
        }
        return Response.json({
          data: [
            {
              id: "102938475610293_sched_1",
              message: "First scheduled post",
              created_time: "2026-12-20T17:00:00+0000",
              scheduled_publish_time: 1798189200,
            },
          ],
          paging: {
            cursors: { after: "sched_cursor_2" },
            next: "https://graph.facebook.com/v27.0/102938475610293/scheduled_posts?access_token=EAAPageToken_fb_list&after=sched_cursor_2",
          },
        });
      }

      if (url.pathname === "/v27.0/102938475610293/published_posts") {
        expect(url.searchParams.get("access_token")).toBe("EAAPageToken_fb_list");
        publishedRequests.push(url);
        return Response.json({
          data: [
            {
              id: "102938475610293_pub_1",
              message: "Published post",
              created_time: "2026-12-19T12:00:00+0000",
              permalink_url: "https://www.facebook.com/102938475610293/posts/pub_1",
            },
          ],
          paging: publishedHasNext
            ? {
                cursors: { before: "cur_before", after: "cur_next_123" },
                next: "https://graph.facebook.com/v27.0/102938475610293/published_posts?after=cur_next_123",
              }
            : {
                cursors: { before: "cur_before", after: "cur_last_page" },
              },
        });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    await expect(fbListPosts({ page_id: "102938475610293", limit: 0 })).rejects.toThrow(ToolError);
    await expect(fbListPosts({ page_id: "102938475610293", limit: 101 })).rejects.toThrow(
      ToolError,
    );

    const refusedZero = await callFbListPostsViaMcp(key, {
      page_id: "102938475610293",
      limit: 0,
    });
    expect(refusedZero.isError).toBe(true);

    const refusedOver = await callFbListPostsViaMcp(key, {
      page_id: "102938475610293",
      limit: 101,
    });
    expect(refusedOver.isError).toBe(true);
    expect(metaCalls).toBe(0);

    const defaultCall = await callFbListPostsViaMcp(key, { page_id: "102938475610293" });
    expect(defaultCall.isError).toBeUndefined();
    const defaultData = JSON.parse(defaultCall.text) as Record<string, unknown>;
    expect(publishedRequests[0]?.searchParams.get("limit")).toBe("25");
    expect(publishedRequests[0]?.searchParams.get("after")).toBeNull();
    expect(defaultData).toEqual({
      scheduled: [
        {
          id: "102938475610293_sched_1",
          message: "First scheduled post",
          created_time: "2026-12-20T17:00:00+0000",
          scheduled_publish_time: 1798189200,
        },
        {
          id: "102938475610293_sched_2",
          message: "Second scheduled post",
          created_time: "2026-12-20T18:00:00+0000",
          scheduled_publish_time: 1798275600,
        },
      ],
      published: [
        {
          id: "102938475610293_pub_1",
          message: "Published post",
          created_time: "2026-12-19T12:00:00+0000",
          permalink_url: "https://www.facebook.com/102938475610293/posts/pub_1",
        },
      ],
      after: "cur_next_123",
    });

    const minLimitCall = await callFbListPostsViaMcp(key, {
      page_id: "102938475610293",
      limit: 1,
      after: "cur_next_123",
    });
    expect(minLimitCall.isError).toBeUndefined();
    expect(publishedRequests[1]?.searchParams.get("limit")).toBe("1");
    expect(publishedRequests[1]?.searchParams.get("after")).toBe("cur_next_123");

    publishedHasNext = false;
    const maxLimitCall = await callFbListPostsViaMcp(key, {
      page_id: "102938475610293",
      limit: 100,
    });
    expect(maxLimitCall.isError).toBeUndefined();
    expect(publishedRequests[2]?.searchParams.get("limit")).toBe("100");
    const lastPageData = JSON.parse(maxLimitCall.text) as Record<string, unknown>;
    expect("after" in lastPageData).toBe(false);
  });
});
