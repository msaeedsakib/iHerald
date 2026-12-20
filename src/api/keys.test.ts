import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { withApi } from "../auth/guard";
import { SESSION_COOKIE, createSession } from "../auth/session";
import { db } from "../db/client";
import { accessKeys } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { handleCreateKey, handleListKeys } from "./keys";

const listKeys = withApi(() => handleListKeys());
const createKey = withApi((req) => handleCreateKey(req));

function makeAuthedRequest(method: "GET" | "POST", body?: unknown): Request {
  const { token } = createSession();
  const headers: Record<string, string> = {
    cookie: `${SESSION_COOKIE}=${token}`,
  };
  let serialized: string | undefined;

  if (method === "POST") {
    headers.origin = "https://iherald.test";
    headers["content-type"] = "application/json";
    serialized = JSON.stringify(body ?? {});
  }

  return new Request("https://iherald.test/api/keys", {
    method,
    headers,
    body: serialized,
  });
}

beforeEach(() => {
  db.delete(accessKeys).run();
});

describe("access key routes", () => {
  test("creates an ihk_ base62 key stored only as its SHA-256 hash and never returned by GET /api/keys", async () => {
    const createResponse = await createKey(
      makeAuthedRequest("POST", { name: "Claude Code on MacBook" }),
    );
    expect(createResponse.status).toBe(201);

    const created = (await createResponse.json()) as {
      id: number;
      name: string;
      key: string;
    };
    expect(created.name).toBe("Claude Code on MacBook");
    expect(created.key).toMatch(/^ihk_[0-9A-Za-z]{28}$/);

    const stored = db
      .select()
      .from(accessKeys)
      .where(eq(accessKeys.id, created.id))
      .get();
    expect(stored).toBeDefined();
    expect(stored?.name).toBe("Claude Code on MacBook");
    expect(stored?.keyHash).toBe(sha256Hex(created.key));
    expect(stored?.keyHash).not.toBe(created.key);
    expect(stored?.lastUsedAt).toBeNull();

    const listResponse = await listKeys(makeAuthedRequest("GET"));
    expect(listResponse.status).toBe(200);
    const listText = await listResponse.text();
    expect(listText).not.toContain(created.key);
    expect(listText).not.toContain(stored!.keyHash);

    const listPayload = JSON.parse(listText) as {
      mcp_url: string;
      keys: Array<{
        id: number;
        name: string;
        created_at: string;
        last_used_at: string | null;
      }>;
    };
    expect(listPayload.mcp_url).toBe("https://iherald.test/mcp");
    expect(listPayload.keys).toHaveLength(1);
    expect(listPayload.keys[0]).toEqual({
      id: created.id,
      name: "Claude Code on MacBook",
      created_at: new Date(stored!.createdAt).toISOString(),
      last_used_at: null,
    });
  });

  test("accepts 60-character and duplicate names while refusing empty and 61-character names with no row created", async () => {
    const sixtyCharName = "k".repeat(60);

    const first = await createKey(makeAuthedRequest("POST", { name: sixtyCharName }));
    expect(first.status).toBe(201);
    const firstBody = (await first.json()) as { id: number; name: string; key: string };
    expect(firstBody.name).toBe(sixtyCharName);

    const duplicate = await createKey(makeAuthedRequest("POST", { name: sixtyCharName }));
    expect(duplicate.status).toBe(201);
    const duplicateBody = (await duplicate.json()) as { id: number; name: string; key: string };
    expect(duplicateBody.name).toBe(sixtyCharName);
    expect(duplicateBody.id).not.toBe(firstBody.id);
    expect(duplicateBody.key).not.toBe(firstBody.key);

    for (const invalidName of ["", "   ", "k".repeat(61)]) {
      const response = await createKey(makeAuthedRequest("POST", { name: invalidName }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid name" });
    }

    const rows = db.select().from(accessKeys).all();
    expect(rows).toHaveLength(2);
  });
});
