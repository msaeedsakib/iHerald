import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { listComments } from "./list-comments";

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

function seedAccessKeyAndBusiness(): string {
  const key = "ihk_ListCommentsTestKey000000001";
  db.insert(accessKeys)
    .values({
      name: "Test Agent",
      keyHash: sha256Hex(key),
      createdAt: Date.now(),
      lastUsedAt: null,
    })
    .run();

  const bizToken = "EAAListCommentsBizToken_2222";
  db.insert(businesses)
    .values({
      name: "Irixsoft",
      tokenCiphertext: encryptToken(bizToken),
      tokenHash: sha256Hex(bizToken),
      tokenEnding: "2222",
      shieldColour: "#2A4B9B",
      createdAt: 1_000,
    })
    .run();

  return key;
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

describe("list_comments", () => {
  test("both ids or neither is refused with Give exactly one of page_id and instagram_account_id, an empty post_id is refused, limit 0 is refused on both platforms, and Facebook limit 100 passes while 101 is refused, and Instagram limit 50 passes while 51 is refused, all with no Meta call for the refusals", async () => {
    const key = seedAccessKeyAndBusiness();
    let metaCalls = 0;
    const commentRequests: URL[] = [];

    mockFetch(async (input) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAAPageToken_comments",
              instagram_business_account: {
                id: "17841400123456789",
                username: "irixsoft",
              },
            },
          ],
        });
      }

      if (url.pathname.endsWith("/comments")) {
        commentRequests.push(url);
        return Response.json({ data: [] });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    await expect(
      listComments({
        page_id: "102938475610293",
        instagram_account_id: "17841400123456789",
        post_id: "post_1",
      }),
    ).rejects.toThrow("Give exactly one of page_id and instagram_account_id");

    await expect(listComments({ post_id: "post_1" })).rejects.toThrow(
      "Give exactly one of page_id and instagram_account_id",
    );

    const bothMcp = await callToolViaMcp(key, "list_comments", {
      page_id: "102938475610293",
      instagram_account_id: "17841400123456789",
      post_id: "post_1",
    });
    expect(bothMcp.isError).toBe(true);
    expect(bothMcp.text).toBe("Give exactly one of page_id and instagram_account_id");

    const neitherMcp = await callToolViaMcp(key, "list_comments", {
      post_id: "post_1",
    });
    expect(neitherMcp.isError).toBe(true);
    expect(neitherMcp.text).toBe("Give exactly one of page_id and instagram_account_id");

    await expect(listComments({ page_id: "102938475610293", post_id: "" })).rejects.toThrow(
      ToolError,
    );
    await expect(
      listComments({ instagram_account_id: "17841400123456789", post_id: "   " }),
    ).rejects.toThrow(ToolError);
    const emptyPostMcp = await callToolViaMcp(key, "list_comments", {
      page_id: "102938475610293",
      post_id: "",
    });
    expect(emptyPostMcp.isError).toBe(true);

    await expect(
      listComments({ page_id: "102938475610293", post_id: "post_1", limit: 0 }),
    ).rejects.toThrow(ToolError);
    await expect(
      listComments({ instagram_account_id: "17841400123456789", post_id: "media_1", limit: 0 }),
    ).rejects.toThrow(ToolError);
    const fbLimitZeroMcp = await callToolViaMcp(key, "list_comments", {
      page_id: "102938475610293",
      post_id: "post_1",
      limit: 0,
    });
    expect(fbLimitZeroMcp.isError).toBe(true);
    const igLimitZeroMcp = await callToolViaMcp(key, "list_comments", {
      instagram_account_id: "17841400123456789",
      post_id: "media_1",
      limit: 0,
    });
    expect(igLimitZeroMcp.isError).toBe(true);

    await expect(
      listComments({ page_id: "102938475610293", post_id: "post_1", limit: 101 }),
    ).rejects.toThrow(ToolError);
    const fbLimit101Mcp = await callToolViaMcp(key, "list_comments", {
      page_id: "102938475610293",
      post_id: "post_1",
      limit: 101,
    });
    expect(fbLimit101Mcp.isError).toBe(true);

    await expect(
      listComments({ instagram_account_id: "17841400123456789", post_id: "media_1", limit: 51 }),
    ).rejects.toThrow(ToolError);
    const igLimit51Mcp = await callToolViaMcp(key, "list_comments", {
      instagram_account_id: "17841400123456789",
      post_id: "media_1",
      limit: 51,
    });
    expect(igLimit51Mcp.isError).toBe(true);

    expect(metaCalls).toBe(0);

    const fbLimit100 = await callToolViaMcp(key, "list_comments", {
      page_id: "102938475610293",
      post_id: "102938475610293_987654321",
      limit: 100,
    });
    expect(fbLimit100.isError).toBeUndefined();
    expect(commentRequests[0]?.searchParams.get("limit")).toBe("100");

    const igLimit50 = await callToolViaMcp(key, "list_comments", {
      instagram_account_id: "17841400123456789",
      post_id: "17901234567890123",
      limit: 50,
    });
    expect(igLimit50.isError).toBeUndefined();
    expect(commentRequests[1]?.searchParams.get("limit")).toBe("50");
  });

  test("the Facebook request asks for top-level comments with replies and is_hidden, and the Instagram request asks for replies and hidden", async () => {
    const key = seedAccessKeyAndBusiness();
    const commentRequests: URL[] = [];
    let hasNext = true;

    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAAPageToken_comments_fields",
              instagram_business_account: {
                id: "17841400123456789",
                username: "irixsoft",
              },
            },
          ],
        });
      }

      if (url.pathname === "/v27.0/102938475610293_987654321/comments") {
        expect(url.searchParams.get("access_token")).toBe("EAAPageToken_comments_fields");
        commentRequests.push(url);
        return Response.json({
          data: [
            {
              id: "987654321_111",
              message: "Hidden comment",
              created_time: "2026-12-20T12:00:00+0000",
              from: { id: "u1", name: "Alice" },
              is_hidden: true,
              comment_count: 1,
              comments: {
                data: [
                  {
                    id: "987654321_112",
                    message: "Page reply",
                    created_time: "2026-12-20T12:05:00+0000",
                    from: { id: "102938475610293", name: "Irixsoft" },
                    is_hidden: false,
                  },
                ],
              },
            },
          ],
          paging: hasNext
            ? {
                cursors: { after: "fb_cur_2" },
                next: "https://graph.facebook.com/v27.0/102938475610293_987654321/comments?after=fb_cur_2",
              }
            : { cursors: { after: "fb_cur_last" } },
        });
      }

      if (url.pathname === "/v27.0/17901234567890123/comments") {
        expect(url.searchParams.get("access_token")).toBe("EAAPageToken_comments_fields");
        commentRequests.push(url);
        return Response.json({
          data: [
            {
              id: "17911111111111111",
              text: "Instagram hidden comment",
              timestamp: "2026-12-20T13:00:00+0000",
              username: "bob",
              hidden: true,
              replies: {
                data: [
                  {
                    id: "17911111111111112",
                    text: "Instagram reply",
                    timestamp: "2026-12-20T13:05:00+0000",
                    username: "irixsoft",
                    hidden: false,
                  },
                ],
              },
            },
          ],
          paging: hasNext
            ? {
                cursors: { after: "ig_cur_2" },
                next: "https://graph.facebook.com/v27.0/17901234567890123/comments?after=ig_cur_2",
              }
            : { cursors: { after: "ig_cur_last" } },
        });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    const fbResult = await callToolViaMcp(key, "list_comments", {
      page_id: "102938475610293",
      post_id: "102938475610293_987654321",
    });
    expect(fbResult.isError).toBeUndefined();
    const fbReq = commentRequests[0]!;
    expect(fbReq.searchParams.get("filter")).toBe("toplevel");
    expect(fbReq.searchParams.get("limit")).toBe("25");
    expect(fbReq.searchParams.get("fields")).toBe(
      "id,message,created_time,from,is_hidden,comment_count,comments{id,message,created_time,from,is_hidden}",
    );
    expect(JSON.parse(fbResult.text)).toEqual({
      comments: [
        {
          id: "987654321_111",
          message: "Hidden comment",
          created_time: "2026-12-20T12:00:00+0000",
          from: { id: "u1", name: "Alice" },
          is_hidden: true,
          comment_count: 1,
          comments: {
            data: [
              {
                id: "987654321_112",
                message: "Page reply",
                created_time: "2026-12-20T12:05:00+0000",
                from: { id: "102938475610293", name: "Irixsoft" },
                is_hidden: false,
              },
            ],
          },
        },
      ],
      after: "fb_cur_2",
    });

    hasNext = false;
    const igResult = await callToolViaMcp(key, "list_comments", {
      instagram_account_id: "17841400123456789",
      post_id: "17901234567890123",
      after: "ig_cur_1",
    });
    expect(igResult.isError).toBeUndefined();
    const igReq = commentRequests[1]!;
    expect(igReq.searchParams.get("filter")).toBeNull();
    expect(igReq.searchParams.get("limit")).toBe("25");
    expect(igReq.searchParams.get("after")).toBe("ig_cur_1");
    expect(igReq.searchParams.get("fields")).toBe(
      "id,text,timestamp,username,hidden,replies{id,text,timestamp,username,hidden}",
    );
    const igPayload = JSON.parse(igResult.text) as Record<string, unknown>;
    expect(igPayload).toEqual({
      comments: [
        {
          id: "17911111111111111",
          text: "Instagram hidden comment",
          timestamp: "2026-12-20T13:00:00+0000",
          username: "bob",
          hidden: true,
          replies: {
            data: [
              {
                id: "17911111111111112",
                text: "Instagram reply",
                timestamp: "2026-12-20T13:05:00+0000",
                username: "irixsoft",
                hidden: false,
              },
            ],
          },
        },
      ],
    });
    expect("after" in igPayload).toBe(false);
  });
});
