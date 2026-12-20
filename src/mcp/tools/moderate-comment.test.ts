import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { moderateComment } from "./moderate-comment";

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

describe("moderate_comment", () => {
  test('hide sends is_hidden=true on Facebook and hide=true on Instagram, delete sends DELETE, each returns {"id": <comment_id>, "ok": true}, and action archive is refused with no Meta call', async () => {
    const key = "ihk_ModerateCommentTestKey000001";
    db.insert(accessKeys)
      .values({
        name: "Test Agent",
        keyHash: sha256Hex(key),
        createdAt: Date.now(),
        lastUsedAt: null,
      })
      .run();

    const bizToken = "EAAModerateCommentBizToken_4444";
    db.insert(businesses)
      .values({
        name: "Irixsoft",
        tokenCiphertext: encryptToken(bizToken),
        tokenHash: sha256Hex(bizToken),
        tokenEnding: "4444",
        shieldColour: "#2A4B9B",
        createdAt: 1_000,
      })
      .run();

    let metaCalls = 0;
    const calls: Array<{
      method: string;
      pathname: string;
      query: URLSearchParams;
      body: URLSearchParams;
    }> = [];

    mockFetch(async (input, init) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: "102938475610293",
              name: "Irixsoft",
              access_token: "EAAPageToken_moderate",
              instagram_business_account: {
                id: "17841400123456789",
                username: "irixsoft",
              },
            },
          ],
        });
      }

      if (
        url.pathname === "/v27.0/987654321_123456789" ||
        url.pathname === "/v27.0/17911111111111111"
      ) {
        const bodyText = typeof init?.body === "string" ? init.body : "";
        calls.push({
          method: init?.method ?? "GET",
          pathname: url.pathname,
          query: url.searchParams,
          body: new URLSearchParams(bodyText),
        });
        return Response.json({ success: true });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    await expect(
      moderateComment({
        page_id: "102938475610293",
        instagram_account_id: "17841400123456789",
        comment_id: "987654321_123456789",
        action: "hide",
      }),
    ).rejects.toThrow("Give exactly one of page_id and instagram_account_id");

    await expect(
      moderateComment({ comment_id: "987654321_123456789", action: "hide" }),
    ).rejects.toThrow("Give exactly one of page_id and instagram_account_id");

    await expect(
      moderateComment({ page_id: "102938475610293", comment_id: "", action: "hide" }),
    ).rejects.toThrow(ToolError);

    await expect(
      moderateComment({
        page_id: "102938475610293",
        comment_id: "987654321_123456789",
        action: "archive",
      }),
    ).rejects.toThrow(ToolError);

    const archiveMcp = await callToolViaMcp(key, "moderate_comment", {
      page_id: "102938475610293",
      comment_id: "987654321_123456789",
      action: "archive",
    });
    expect(archiveMcp.isError).toBe(true);
    expect(metaCalls).toBe(0);

    const fbHide = await callToolViaMcp(key, "moderate_comment", {
      page_id: "102938475610293",
      comment_id: "987654321_123456789",
      action: "hide",
    });
    expect(fbHide.isError).toBeUndefined();
    expect(JSON.parse(fbHide.text)).toEqual({ id: "987654321_123456789", ok: true });
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.pathname).toBe("/v27.0/987654321_123456789");
    expect(calls[0]?.body.get("access_token")).toBe("EAAPageToken_moderate");
    expect(calls[0]?.body.get("is_hidden")).toBe("true");
    expect(calls[0]?.body.get("hide")).toBeNull();

    const fbUnhide = await callToolViaMcp(key, "moderate_comment", {
      page_id: "102938475610293",
      comment_id: "987654321_123456789",
      action: "unhide",
    });
    expect(fbUnhide.isError).toBeUndefined();
    expect(JSON.parse(fbUnhide.text)).toEqual({ id: "987654321_123456789", ok: true });
    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.body.get("is_hidden")).toBe("false");

    const igHide = await callToolViaMcp(key, "moderate_comment", {
      instagram_account_id: "17841400123456789",
      comment_id: "17911111111111111",
      action: "hide",
    });
    expect(igHide.isError).toBeUndefined();
    expect(JSON.parse(igHide.text)).toEqual({ id: "17911111111111111", ok: true });
    expect(calls[2]?.method).toBe("POST");
    expect(calls[2]?.pathname).toBe("/v27.0/17911111111111111");
    expect(calls[2]?.body.get("access_token")).toBe("EAAPageToken_moderate");
    expect(calls[2]?.body.get("hide")).toBe("true");
    expect(calls[2]?.body.get("is_hidden")).toBeNull();

    const igUnhide = await callToolViaMcp(key, "moderate_comment", {
      instagram_account_id: "17841400123456789",
      comment_id: "17911111111111111",
      action: "unhide",
    });
    expect(igUnhide.isError).toBeUndefined();
    expect(JSON.parse(igUnhide.text)).toEqual({ id: "17911111111111111", ok: true });
    expect(calls[3]?.method).toBe("POST");
    expect(calls[3]?.body.get("hide")).toBe("false");

    const fbDelete = await callToolViaMcp(key, "moderate_comment", {
      page_id: "102938475610293",
      comment_id: "987654321_123456789",
      action: "delete",
    });
    expect(fbDelete.isError).toBeUndefined();
    expect(JSON.parse(fbDelete.text)).toEqual({ id: "987654321_123456789", ok: true });
    expect(calls[4]?.method).toBe("DELETE");
    expect(calls[4]?.pathname).toBe("/v27.0/987654321_123456789");
    expect(calls[4]?.query.get("access_token")).toBe("EAAPageToken_moderate");

    const igDelete = await callToolViaMcp(key, "moderate_comment", {
      instagram_account_id: "17841400123456789",
      comment_id: "17911111111111111",
      action: "delete",
    });
    expect(igDelete.isError).toBeUndefined();
    expect(JSON.parse(igDelete.text)).toEqual({ id: "17911111111111111", ok: true });
    expect(calls[5]?.method).toBe("DELETE");
    expect(calls[5]?.pathname).toBe("/v27.0/17911111111111111");
    expect(calls[5]?.query.get("access_token")).toBe("EAAPageToken_moderate");
  });
});
