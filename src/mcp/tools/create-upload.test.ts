import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, uploads } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { handleMcpRequest } from "../endpoint";

afterEach(() => {
  setSystemTime();
  db.delete(uploads).run();
  db.delete(accessKeys).run();
});

async function callCreateUploadViaMcp(args: Record<string, unknown>): Promise<{
  isError?: boolean;
  text: string;
}> {
  const key = "ihk_CreateUploadTestKey00000001";
  db.delete(accessKeys).run();
  db.insert(accessKeys)
    .values({
      name: "Test Agent",
      keyHash: sha256Hex(key),
      createdAt: Date.now(),
      lastUsedAt: null,
    })
    .run();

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
        params: { name: "create_upload", arguments: args },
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

describe("create_upload", () => {
  test("an upload created at 2026-12-20 20:10 UTC stores linkExpiresAt 20:25 UTC and only the token's hash, and returns upload_url, media_id (22 base62 characters), url ending /media/<media_id>.png, file_name and expires_at 2026-12-20T20:25:00.000Z", async () => {
    const createdAt = new Date("2026-12-20T20:10:00.000Z");
    const expectedExpiresAt = new Date("2026-12-20T20:25:00.000Z");
    setSystemTime(createdAt);

    const { isError, text } = await callCreateUploadViaMcp({
      file_name: "launch-poster.png",
      type: "image/png",
    });

    expect(isError).toBeUndefined();
    const payload = JSON.parse(text) as {
      upload_url: string;
      media_id: string;
      url: string;
      file_name: string;
      expires_at: string;
    };

    expect(payload.media_id).toMatch(/^[0-9A-Za-z]{22}$/);
    const tokenMatch = /^https:\/\/iherald\.test\/upload\/([0-9A-Za-z]{32})$/.exec(
      payload.upload_url,
    );
    expect(tokenMatch).not.toBeNull();
    const token = tokenMatch![1]!;

    expect(payload.url).toBe(`https://iherald.test/media/${payload.media_id}.png`);
    expect(payload.file_name).toBe("launch-poster.png");
    expect(payload.expires_at).toBe("2026-12-20T20:25:00.000Z");

    const rows = db.select().from(uploads).all();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.mediaId).toBe(payload.media_id);
    expect(row.uploadTokenHash).toBe(sha256Hex(token));
    expect(row.uploadTokenHash).not.toBe(token);
    expect(row.fileName).toBe("launch-poster.png");
    expect(row.type).toBe("image/png");
    expect(row.extension).toBe("png");
    expect(row.createdAt).toBe(createdAt.getTime());
    expect(row.linkExpiresAt).toBe(expectedExpiresAt.getTime());
    expect(row.size).toBeNull();
    expect(row.receivedAt).toBeNull();
    expect(row.hasJpegCopy).toBe(false);
  });

  test("refuses type image/gif and creates no row", async () => {
    const { isError } = await callCreateUploadViaMcp({
      file_name: "animation.gif",
      type: "image/gif",
    });

    expect(isError).toBe(true);
    expect(db.select().from(uploads).all()).toHaveLength(0);
  });

  test("accepts a 255-character file_name and refuses 256-character, empty, and missing file_name with no row", async () => {
    const validName = "a".repeat(255);
    const valid = await callCreateUploadViaMcp({
      file_name: validName,
      type: "video/quicktime",
    });
    expect(valid.isError).toBeUndefined();
    const validPayload = JSON.parse(valid.text) as {
      media_id: string;
      url: string;
      file_name: string;
    };
    expect(validPayload.file_name).toBe(validName);
    expect(validPayload.url).toBe(`https://iherald.test/media/${validPayload.media_id}.mov`);

    const tooLong = await callCreateUploadViaMcp({
      file_name: "a".repeat(256),
      type: "image/png",
    });
    expect(tooLong.isError).toBe(true);

    const empty = await callCreateUploadViaMcp({
      file_name: "",
      type: "image/png",
    });
    expect(empty.isError).toBe(true);

    const missing = await callCreateUploadViaMcp({
      type: "image/png",
    });
    expect(missing.isError).toBe(true);

    const rows = db.select().from(uploads).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.fileName).toBe(validName);
  });
});
