import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { replyComment } from "./reply-comment";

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

describe("reply_comment", () => {
  test("a Facebook reply posts to /{comment_id}/comments and an Instagram reply to /{comment_id}/replies, each with the Page token, and an empty message is refused with no Meta call", async () => {
    const key = "ihk_ReplyCommentTestKey000000001";
    db.insert(accessKeys)
      .values({
        name: "Test Agent",
        keyHash: sha256Hex(key),
        createdAt: Date.now(),
        lastUsedAt: null,
      })
      .run();

    const bizToken = "EAAReplyCommentBizToken_3333";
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
    const postCalls: Array<{ pathname: string; method: string; body: URLSearchParams }> = [];

    mockFetch(async (input, init) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAAPageToken_reply",
              instagram_business_account: {
                id: "17841400123456789",
                username: "irixsoft",
              },
            },
          ],
        });
      }

      if (
        url.pathname === "/v27.0/987654321_123456789/comments" ||
        url.pathname === "/v27.0/17911111111111111/replies"
      ) {
        const bodyText = typeof init?.body === "string" ? init.body : "";
        postCalls.push({
          pathname: url.pathname,
          method: init?.method ?? "GET",
          body: new URLSearchParams(bodyText),
        });
        return Response.json({
          id: url.pathname.endsWith("/comments") ? "987654321_reply_1" : "17911111111111199",
        });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    await expect(
      replyComment({
        page_id: "102938475610293",
        instagram_account_id: "17841400123456789",
        comment_id: "987654321_123456789",
        message: "Thanks!",
      }),
    ).rejects.toThrow("Give exactly one of page_id and instagram_account_id");

    await expect(
      replyComment({ comment_id: "987654321_123456789", message: "Thanks!" }),
    ).rejects.toThrow("Give exactly one of page_id and instagram_account_id");

    await expect(
      replyComment({ page_id: "102938475610293", comment_id: "", message: "Thanks!" }),
    ).rejects.toThrow(ToolError);

    await expect(
      replyComment({
        page_id: "102938475610293",
        comment_id: "987654321_123456789",
        message: "",
      }),
    ).rejects.toThrow(ToolError);

    await expect(
      replyComment({
        instagram_account_id: "17841400123456789",
        comment_id: "17911111111111111",
        message: "   ",
      }),
    ).rejects.toThrow(ToolError);

    const emptyMessageMcp = await callToolViaMcp(key, "reply_comment", {
      page_id: "102938475610293",
      comment_id: "987654321_123456789",
      message: "",
    });
    expect(emptyMessageMcp.isError).toBe(true);
    expect(metaCalls).toBe(0);

    const fbReply = await callToolViaMcp(key, "reply_comment", {
      page_id: "102938475610293",
      comment_id: "987654321_123456789",
      message: "Thanks for reaching out!",
    });
    expect(fbReply.isError).toBeUndefined();
    expect(JSON.parse(fbReply.text)).toEqual({ id: "987654321_reply_1" });
    expect(postCalls[0]?.method).toBe("POST");
    expect(postCalls[0]?.pathname).toBe("/v27.0/987654321_123456789/comments");
    expect(postCalls[0]?.body.get("access_token")).toBe("EAAPageToken_reply");
    expect(postCalls[0]?.body.get("message")).toBe("Thanks for reaching out!");

    const igReply = await callToolViaMcp(key, "reply_comment", {
      instagram_account_id: "17841400123456789",
      comment_id: "17911111111111111",
      message: "Glad you liked it!",
    });
    expect(igReply.isError).toBeUndefined();
    expect(JSON.parse(igReply.text)).toEqual({ id: "17911111111111199" });
    expect(postCalls[1]?.method).toBe("POST");
    expect(postCalls[1]?.pathname).toBe("/v27.0/17911111111111111/replies");
    expect(postCalls[1]?.body.get("access_token")).toBe("EAAPageToken_reply");
    expect(postCalls[1]?.body.get("message")).toBe("Glad you liked it!");
  });
});
