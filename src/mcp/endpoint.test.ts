import { afterEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { accessKeys } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { handleMcpRequest } from "./endpoint";

afterEach(() => {
  db.delete(accessKeys).run();
});

function mcpPostRequest(
  body: unknown,
  headers: Record<string, string> = {},
): Request {
  return new Request("https://iherald.test/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function initializeBody() {
  return {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "test-client", version: "1.0.0" },
    },
  };
}

function parseSseJsonRpc(bodyText: string): unknown {
  const dataLines = bodyText
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim())
    .filter((line) => line.length > 0);
  if (dataLines.length === 0) {
    throw new Error(`Expected SSE data frame, got: ${bodyText}`);
  }
  return JSON.parse(dataLines[dataLines.length - 1]!);
}

describe("/mcp endpoint", () => {
  test('requests with no Authorization header, a non-Bearer header, or an unknown key answer 401 {"error":"invalid access key"}, and a valid key reaches the MCP server', async () => {
    const validKey = "ihk_ValidTestKey0000000000000001";
    const inserted = db
      .insert(accessKeys)
      .values({
        name: "Claude Code",
        keyHash: sha256Hex(validKey),
        createdAt: Date.parse("2026-12-20T19:00:00Z"),
        lastUsedAt: null,
      })
      .returning()
      .get();

    const noHeader = await handleMcpRequest(mcpPostRequest(initializeBody()));
    expect(noHeader.status).toBe(401);
    expect(await noHeader.json()).toEqual({ error: "invalid access key" });

    const nonBearer = await handleMcpRequest(
      mcpPostRequest(initializeBody(), { authorization: `Basic ${validKey}` }),
    );
    expect(nonBearer.status).toBe(401);
    expect(await nonBearer.json()).toEqual({ error: "invalid access key" });

    const unknownKey = await handleMcpRequest(
      mcpPostRequest(initializeBody(), {
        authorization: "Bearer ihk_UnknownKey000000000000000000",
      }),
    );
    expect(unknownKey.status).toBe(401);
    expect(await unknownKey.json()).toEqual({ error: "invalid access key" });

    const initResponse = await handleMcpRequest(
      mcpPostRequest(initializeBody(), { authorization: `Bearer ${validKey}` }),
    );
    expect(initResponse.status).toBe(200);
    const initPayload = parseSseJsonRpc(await initResponse.text()) as {
      result?: { serverInfo?: { name?: string } };
    };
    expect(initPayload.result?.serverInfo?.name).toBe("iherald");

    const listToolsResponse = await handleMcpRequest(
      mcpPostRequest(
        { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
        { authorization: `Bearer ${validKey}` },
      ),
    );
    expect(listToolsResponse.status).toBe(200);
    const listToolsPayload = parseSseJsonRpc(await listToolsResponse.text()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    expect(listToolsPayload.result?.tools?.map((t) => t.name)).toContain("list_accounts");

    db.delete(accessKeys).where(eq(accessKeys.id, inserted.id)).run();
    const revokedResponse = await handleMcpRequest(
      mcpPostRequest(initializeBody(), { authorization: `Bearer ${validKey}` }),
    );
    expect(revokedResponse.status).toBe(401);
    expect(await revokedResponse.json()).toEqual({ error: "invalid access key" });
  });

  test("with lastUsedAt 2026-12-20 20:05:00 UTC, a request at 20:05:45 leaves it unchanged and one at 20:06:00 sets 20:06:00, and an empty lastUsedAt is set on the first request", async () => {
    const key = "ihk_TimestampKey0000000000000001";
    const inserted = db
      .insert(accessKeys)
      .values({
        name: "T3 Code",
        keyHash: sha256Hex(key),
        createdAt: Date.parse("2026-12-20T19:00:00Z"),
        lastUsedAt: null,
      })
      .returning()
      .get();

    const t200500 = Date.parse("2026-12-20T20:05:00Z");
    const t200517 = Date.parse("2026-12-20T20:05:17Z");
    const t200545 = Date.parse("2026-12-20T20:05:45Z");
    const t200600 = Date.parse("2026-12-20T20:06:00Z");

    const first = await handleMcpRequest(
      mcpPostRequest(initializeBody(), { authorization: `Bearer ${key}` }),
      { now: () => t200517 },
    );
    expect(first.status).toBe(200);
    await first.text();

    let row = db.select().from(accessKeys).where(eq(accessKeys.id, inserted.id)).get();
    expect(row?.lastUsedAt).toBe(t200500);

    const withinMinute = await handleMcpRequest(
      mcpPostRequest(initializeBody(), { authorization: `Bearer ${key}` }),
      { now: () => t200545 },
    );
    expect(withinMinute.status).toBe(200);
    await withinMinute.text();

    row = db.select().from(accessKeys).where(eq(accessKeys.id, inserted.id)).get();
    expect(row?.lastUsedAt).toBe(t200500);

    const nextMinute = await handleMcpRequest(
      mcpPostRequest(initializeBody(), { authorization: `Bearer ${key}` }),
      { now: () => t200600 },
    );
    expect(nextMinute.status).toBe(200);
    await nextMinute.text();

    row = db.select().from(accessKeys).where(eq(accessKeys.id, inserted.id)).get();
    expect(row?.lastUsedAt).toBe(t200600);
  });
});
