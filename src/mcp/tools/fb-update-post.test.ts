import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { fbUpdatePost } from "./fb-update-post";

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

async function callFbUpdatePostViaMcp(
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
        params: { name: "fb_update_post", arguments: args },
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

function seedKeyAndBusiness(key: string, bizToken: string): void {
  db.insert(accessKeys)
    .values({
      name: "Test Agent",
      keyHash: sha256Hex(key),
      createdAt: Date.now(),
      lastUsedAt: null,
    })
    .run();

  db.insert(businesses)
    .values({
      name: "Irixsoft",
      tokenCiphertext: encryptToken(bizToken),
      tokenHash: sha256Hex(bizToken),
      tokenEnding: bizToken.slice(-4),
      shieldColour: "#2A4B9B",
      createdAt: 1_000,
    })
    .run();
}

describe("fb_update_post", () => {
  test('an object whose metadata type is video is updated with description, a feed post with message, and both return {"id": <post_id>, "ok": true}', async () => {
    const key = "ihk_FbUpdatePostTestKey000000001";
    seedKeyAndBusiness(key, "EAAFbUpdatePostBizToken_1111");

    const postUpdates: Array<{ path: string; body: URLSearchParams }> = [];
    const metadataReads: URL[] = [];

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";

      if (url.pathname === "/v27.0/me/accounts" && method === "GET") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAAPageToken_fb_update",
            },
          ],
        });
      }

      if (url.pathname === "/v27.0/987654321012345" && method === "GET") {
        expect(url.searchParams.get("metadata")).toBe("1");
        expect(url.searchParams.get("access_token")).toBe("EAAPageToken_fb_update");
        metadataReads.push(url);
        return Response.json({
          id: "987654321012345",
          metadata: { type: "video" },
        });
      }

      if (url.pathname === "/v27.0/102938475610293_987654321" && method === "GET") {
        expect(url.searchParams.get("metadata")).toBe("1");
        expect(url.searchParams.get("access_token")).toBe("EAAPageToken_fb_update");
        metadataReads.push(url);
        return Response.json({
          id: "102938475610293_987654321",
          metadata: { type: "post" },
        });
      }

      if (url.pathname === "/v27.0/102938475610293_other_app" && method === "GET") {
        return Response.json({
          id: "102938475610293_other_app",
          metadata: { type: "post" },
        });
      }

      if (
        (url.pathname === "/v27.0/987654321012345" ||
          url.pathname === "/v27.0/102938475610293_987654321") &&
        method === "POST"
      ) {
        const params = new URLSearchParams(String(init?.body ?? ""));
        expect(params.get("access_token")).toBe("EAAPageToken_fb_update");
        postUpdates.push({ path: url.pathname, body: params });
        return Response.json({ success: true });
      }

      if (url.pathname === "/v27.0/102938475610293_other_app" && method === "POST") {
        return Response.json(
          {
            error: {
              message: "(#200) The user hasn't authorized the application to perform this action",
              code: 200,
              error_subcode: 1349125,
            },
          },
          { status: 403 },
        );
      }

      throw new Error(`Unexpected Meta request: ${method} ${url.toString()}`);
    });

    const videoResult = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "987654321012345",
      message: "Updated video description.",
    });
    expect(videoResult.isError).toBeUndefined();
    expect(JSON.parse(videoResult.text)).toEqual({
      id: "987654321012345",
      ok: true,
    });

    const feedResult = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "102938475610293_987654321",
      message: "Updated launch details.",
    });
    expect(feedResult.isError).toBeUndefined();
    expect(JSON.parse(feedResult.text)).toEqual({
      id: "102938475610293_987654321",
      ok: true,
    });

    expect(metadataReads).toHaveLength(2);
    expect(postUpdates).toHaveLength(2);

    expect(postUpdates[0]?.path).toBe("/v27.0/987654321012345");
    expect(postUpdates[0]?.body.get("description")).toBe("Updated video description.");
    expect(postUpdates[0]?.body.get("message")).toBeNull();

    expect(postUpdates[1]?.path).toBe("/v27.0/102938475610293_987654321");
    expect(postUpdates[1]?.body.get("message")).toBe("Updated launch details.");
    expect(postUpdates[1]?.body.get("description")).toBeNull();

    const metaRefusal = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "102938475610293_other_app",
      message: "Attempted edit.",
    });
    expect(metaRefusal.isError).toBe(true);
    expect(JSON.parse(metaRefusal.text)).toEqual({
      message: "(#200) The user hasn't authorized the application to perform this action",
      code: 200,
      error_subcode: 1349125,
    });
  });

  test("an empty post_id or an empty message is refused with no Meta call", async () => {
    const key = "ihk_FbUpdatePostTestKey000000002";
    seedKeyAndBusiness(key, "EAAFbUpdatePostBizToken_2222");

    let metaCalls = 0;
    mockFetch(async () => {
      metaCalls += 1;
      throw new Error("Meta should not be called");
    });

    await expect(
      fbUpdatePost({ page_id: "102938475610293", post_id: "", message: "Hello" }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbUpdatePost({ page_id: "102938475610293", post_id: "   ", message: "Hello" }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbUpdatePost({ page_id: "102938475610293", post_id: "102938475610293_1", message: "" }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbUpdatePost({ page_id: "102938475610293", post_id: "102938475610293_1", message: "   " }),
    ).rejects.toThrow(ToolError);

    const missingPostId = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      message: "Hello",
    });
    expect(missingPostId.isError).toBe(true);

    const emptyPostId = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "",
      message: "Hello",
    });
    expect(emptyPostId.isError).toBe(true);

    const whitespacePostId = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "   ",
      message: "Hello",
    });
    expect(whitespacePostId.isError).toBe(true);

    const missingMessage = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "102938475610293_1",
    });
    expect(missingMessage.isError).toBe(true);

    const emptyMessage = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "102938475610293_1",
      message: "",
    });
    expect(emptyMessage.isError).toBe(true);

    const whitespaceMessage = await callFbUpdatePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "102938475610293_1",
      message: "   ",
    });
    expect(whitespaceMessage.isError).toBe(true);

    expect(metaCalls).toBe(0);
  });
});
