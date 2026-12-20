import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { igListMedia } from "./ig-list-media";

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

async function callToolViaMcp(
  key: string,
  name: string,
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
        params: { name, arguments: args },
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

describe("ig_list_media", () => {
  test("limit 0 and 101 are refused with no Meta call, no limit sends 25, the call uses the linked Page's token, and after is returned only when Meta's answer has a next page", async () => {
    const key = "ihk_IgListMediaTestKey0000000001";
    db.insert(accessKeys)
      .values({
        name: "Test Agent",
        keyHash: sha256Hex(key),
        createdAt: Date.now(),
        lastUsedAt: null,
      })
      .run();

    const bizToken = "EAAIgListMediaBizToken_1111";
    db.insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(bizToken),
        tokenHash: sha256Hex(bizToken),
        tokenEnding: "1111",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .run();

    const mediaRequests: URL[] = [];
    let metaCalls = 0;
    let hasNext = true;

    mockFetch(async (input) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAALinkedPageToken_ig_media",
              instagram_business_account: {
                id: "17841400123456789",
                username: "irixsoft",
              },
            },
          ],
        });
      }

      if (url.pathname === "/v27.0/17841400123456789/media") {
        expect(url.searchParams.get("access_token")).toBe("EAALinkedPageToken_ig_media");
        mediaRequests.push(url);
        return Response.json({
          data: [
            {
              id: "17901234567890123",
              caption: "Behind the scenes.",
              media_type: "IMAGE",
              media_product_type: "FEED",
              permalink: "https://www.instagram.com/p/ABC123/",
              timestamp: "2026-12-19T12:00:00+0000",
              like_count: 42,
              comments_count: 5,
            },
          ],
          paging: hasNext
            ? {
                cursors: { before: "cur_before", after: "cur_ig_next_1" },
                next: "https://graph.facebook.com/v27.0/17841400123456789/media?after=cur_ig_next_1",
              }
            : {
                cursors: { before: "cur_before", after: "cur_ig_last" },
              },
        });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    await expect(
      igListMedia({ instagram_account_id: "17841400123456789", limit: 0 }),
    ).rejects.toThrow(ToolError);
    await expect(
      igListMedia({ instagram_account_id: "17841400123456789", limit: 101 }),
    ).rejects.toThrow(ToolError);

    const refusedZero = await callToolViaMcp(key, "ig_list_media", {
      instagram_account_id: "17841400123456789",
      limit: 0,
    });
    expect(refusedZero.isError).toBe(true);

    const refusedOver = await callToolViaMcp(key, "ig_list_media", {
      instagram_account_id: "17841400123456789",
      limit: 101,
    });
    expect(refusedOver.isError).toBe(true);
    expect(metaCalls).toBe(0);

    const defaultCall = await callToolViaMcp(key, "ig_list_media", {
      instagram_account_id: "17841400123456789",
    });
    expect(defaultCall.isError).toBeUndefined();
    expect(mediaRequests[0]?.searchParams.get("limit")).toBe("25");
    expect(mediaRequests[0]?.searchParams.get("after")).toBeNull();
    expect(mediaRequests[0]?.searchParams.get("fields")).toBe(
      "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count",
    );
    expect(JSON.parse(defaultCall.text)).toEqual({
      media: [
        {
          id: "17901234567890123",
          caption: "Behind the scenes.",
          media_type: "IMAGE",
          media_product_type: "FEED",
          permalink: "https://www.instagram.com/p/ABC123/",
          timestamp: "2026-12-19T12:00:00+0000",
          like_count: 42,
          comments_count: 5,
        },
      ],
      after: "cur_ig_next_1",
    });

    hasNext = false;
    const secondPageCall = await callToolViaMcp(key, "ig_list_media", {
      instagram_account_id: "17841400123456789",
      limit: 100,
      after: "cur_ig_next_1",
    });
    expect(secondPageCall.isError).toBeUndefined();
    expect(mediaRequests[1]?.searchParams.get("limit")).toBe("100");
    expect(mediaRequests[1]?.searchParams.get("after")).toBe("cur_ig_next_1");
    const lastPageData = JSON.parse(secondPageCall.text) as Record<string, unknown>;
    expect("after" in lastPageData).toBe(false);
  });
});
