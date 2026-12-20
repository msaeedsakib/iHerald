import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { fbDeletePost } from "./fb-delete-post";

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

async function callFbDeletePostViaMcp(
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
        params: { name: "fb_delete_post", arguments: args },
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

describe("fb_delete_post", () => {
  test('a delete sends DELETE /{post_id} with the Page token and returns {"id": <post_id>, "ok": true}, and an empty post_id is refused with no Meta call', async () => {
    const key = "ihk_FbDeletePostTestKey000000001";
    db.insert(accessKeys)
      .values({
        name: "Test Agent",
        keyHash: sha256Hex(key),
        createdAt: Date.now(),
        lastUsedAt: null,
      })
      .run();

    const bizToken = "EAAFbDeletePostBizToken_3333";
    db.insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(bizToken),
        tokenHash: sha256Hex(bizToken),
        tokenEnding: "3333",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .run();

    let metaCalls = 0;
    const deleteRequests: URL[] = [];

    mockFetch(async (input, init) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());
      const method = init?.method ?? "GET";

      if (url.pathname === "/v27.0/me/accounts" && method === "GET") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAAPageToken_fb_delete",
            },
          ],
        });
      }

      if (url.pathname === "/v27.0/102938475610293_987654321" && method === "DELETE") {
        expect(url.searchParams.get("access_token")).toBe("EAAPageToken_fb_delete");
        deleteRequests.push(url);
        return Response.json({ success: true });
      }

      throw new Error(`Unexpected Meta request: ${method} ${url.toString()}`);
    });

    await expect(
      fbDeletePost({ page_id: "102938475610293", post_id: "" }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbDeletePost({ page_id: "102938475610293", post_id: "   " }),
    ).rejects.toThrow(ToolError);

    const missingPostId = await callFbDeletePostViaMcp(key, {
      page_id: "102938475610293",
    });
    expect(missingPostId.isError).toBe(true);

    const emptyPostId = await callFbDeletePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "",
    });
    expect(emptyPostId.isError).toBe(true);

    const whitespacePostId = await callFbDeletePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "   ",
    });
    expect(whitespacePostId.isError).toBe(true);

    expect(metaCalls).toBe(0);

    const deleted = await callFbDeletePostViaMcp(key, {
      page_id: "102938475610293",
      post_id: "102938475610293_987654321",
    });
    expect(deleted.isError).toBeUndefined();
    expect(JSON.parse(deleted.text)).toEqual({
      id: "102938475610293_987654321",
      ok: true,
    });
    expect(deleteRequests).toHaveLength(1);
    expect(deleteRequests[0]?.pathname).toBe("/v27.0/102938475610293_987654321");
  });
});
