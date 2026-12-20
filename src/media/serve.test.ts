import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, rmSync } from "node:fs";
import sharp from "sharp";
import { db } from "../db/client";
import { uploads } from "../db/schema";
import { getEnv } from "../env";
import { createUpload } from "../mcp/tools/create-upload";
import { resolveMediaItems } from "./items";
import { handleMediaGet } from "./serve";
import { handleUploadPut, mediaFilePath } from "./uploads";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function extractToken(uploadUrl: string): string {
  return uploadUrl.split("/upload/")[1]!;
}

function clearMediaFiles(): void {
  const { stateDir } = getEnv();
  for (const name of readdirSync(stateDir)) {
    if (!name.startsWith("iherald.db")) {
      rmSync(mediaFilePath(name), { force: true });
    }
  }
}

async function makePngBytes(width = 24, height = 16): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 42, g: 75, b: 155, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  return Uint8Array.from(buf);
}

afterEach(() => {
  db.delete(uploads).run();
  clearMediaFiles();
});

describe("handleMediaGet", () => {
  test("a received PNG upload answers GET with its bytes, Content-Type: image/png and X-Content-Type-Options: nosniff, a Range: bytes=0-9 request answers 206 with 10 bytes, and HEAD answers the same headers with no body", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const pngBytes = await makePngBytes();

    const created = await createUpload(
      { file_name: "launch-poster.png", type: "image/png" },
      { now: () => createdAt },
    );
    const putRes = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: pngBytes,
      }),
      extractToken(created.upload_url),
      { now: () => receivedAt },
    );
    expect(putRes.status).toBe(201);

    const fileName = `${created.media_id}.png`;
    const getRes = handleMediaGet(new Request(created.url, { method: "GET" }), fileName, {
      now: () => receivedAt + 1_000,
    });
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("content-type")).toBe("image/png");
    expect(getRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(getRes.headers.get("accept-ranges")).toBe("bytes");
    expect(getRes.headers.get("content-length")).toBe(String(pngBytes.byteLength));
    expect(new Uint8Array(await getRes.arrayBuffer())).toEqual(pngBytes);

    const rangeRes = handleMediaGet(
      new Request(created.url, {
        method: "GET",
        headers: { range: "bytes=0-9" },
      }),
      fileName,
      { now: () => receivedAt + 1_000 },
    );
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("content-type")).toBe("image/png");
    expect(rangeRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(rangeRes.headers.get("content-range")).toBe(`bytes 0-9/${pngBytes.byteLength}`);
    expect(rangeRes.headers.get("content-length")).toBe("10");
    expect(new Uint8Array(await rangeRes.arrayBuffer())).toEqual(pngBytes.slice(0, 10));

    const headRes = handleMediaGet(new Request(created.url, { method: "HEAD" }), fileName, {
      now: () => receivedAt + 1_000,
    });
    expect(headRes.status).toBe(200);
    expect(headRes.headers.get("content-type")).toBe("image/png");
    expect(headRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(headRes.headers.get("accept-ranges")).toBe("bytes");
    expect(headRes.headers.get("content-length")).toBe(String(pngBytes.byteLength));
    expect((await headRes.arrayBuffer()).byteLength).toBe(0);

    const rangeHeadRes = handleMediaGet(
      new Request(created.url, {
        method: "HEAD",
        headers: { range: "bytes=0-9" },
      }),
      fileName,
      { now: () => receivedAt + 1_000 },
    );
    expect(rangeHeadRes.status).toBe(206);
    expect(rangeHeadRes.headers.get("content-type")).toBe("image/png");
    expect(rangeHeadRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(rangeHeadRes.headers.get("content-range")).toBe(`bytes 0-9/${pngBytes.byteLength}`);
    expect(rangeHeadRes.headers.get("content-length")).toBe("10");
    expect((await rangeHeadRes.arrayBuffer()).byteLength).toBe(0);
  });

  test("the same upload answers 404 at exactly 7 days after receivedAt, and 404 also comes back for an upload still waiting for its file and for an unknown id", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const pngBytes = await makePngBytes();

    const received = await createUpload(
      { file_name: "launch-poster.png", type: "image/png" },
      { now: () => createdAt },
    );
    await handleUploadPut(
      new Request(received.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: pngBytes,
      }),
      extractToken(received.upload_url),
      { now: () => receivedAt },
    );

    const fileName = `${received.media_id}.png`;
    const justBeforeExpiry = handleMediaGet(
      new Request(received.url, { method: "GET" }),
      fileName,
      { now: () => receivedAt + SEVEN_DAYS_MS - 1 },
    );
    expect(justBeforeExpiry.status).toBe(200);

    const atExactSevenDaysGet = handleMediaGet(
      new Request(received.url, { method: "GET" }),
      fileName,
      { now: () => receivedAt + SEVEN_DAYS_MS },
    );
    expect(atExactSevenDaysGet.status).toBe(404);

    const atExactSevenDaysHead = handleMediaGet(
      new Request(received.url, { method: "HEAD" }),
      fileName,
      { now: () => receivedAt + SEVEN_DAYS_MS },
    );
    expect(atExactSevenDaysHead.status).toBe(404);

    const waiting = await createUpload(
      { file_name: "pending.png", type: "image/png" },
      { now: () => createdAt },
    );
    const waitingRes = handleMediaGet(
      new Request(waiting.url, { method: "GET" }),
      `${waiting.media_id}.png`,
      { now: () => createdAt + 1_000 },
    );
    expect(waitingRes.status).toBe(404);

    const unknownRes = handleMediaGet(
      new Request("https://iherald.test/media/4kQ9sV2mXr7Lp0bTz8NcYw.png", { method: "GET" }),
      "4kQ9sV2mXr7Lp0bTz8NcYw.png",
      { now: () => createdAt + 1_000 },
    );
    expect(unknownRes.status).toBe(404);
  });

  test("/media/<id>.jpg answers 404 while hasJpegCopy is no, and serves image/jpeg once it is yes", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const pngBytes = await makePngBytes(20, 14);

    const created = await createUpload(
      { file_name: "launch-poster.png", type: "image/png" },
      { now: () => createdAt },
    );
    await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: pngBytes,
      }),
      extractToken(created.upload_url),
      { now: () => receivedAt },
    );

    const jpegFileName = `${created.media_id}.jpg`;
    const jpegUrl = `https://iherald.test/media/${jpegFileName}`;

    const beforeCopy = handleMediaGet(new Request(jpegUrl, { method: "GET" }), jpegFileName, {
      now: () => receivedAt + 1_000,
    });
    expect(beforeCopy.status).toBe(404);

    await resolveMediaItems([created.media_id], "instagram", {
      now: () => receivedAt + 2_000,
    });

    const afterCopyGet = handleMediaGet(new Request(jpegUrl, { method: "GET" }), jpegFileName, {
      now: () => receivedAt + 3_000,
    });
    expect(afterCopyGet.status).toBe(200);
    expect(afterCopyGet.headers.get("content-type")).toBe("image/jpeg");
    expect(afterCopyGet.headers.get("x-content-type-options")).toBe("nosniff");
    const jpegBytes = new Uint8Array(await afterCopyGet.arrayBuffer());
    const meta = await sharp(jpegBytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(20);
    expect(meta.height).toBe(14);

    const afterCopyHead = handleMediaGet(new Request(jpegUrl, { method: "HEAD" }), jpegFileName, {
      now: () => receivedAt + 3_000,
    });
    expect(afterCopyHead.status).toBe(200);
    expect(afterCopyHead.headers.get("content-type")).toBe("image/jpeg");
    expect(afterCopyHead.headers.get("x-content-type-options")).toBe("nosniff");
    expect(afterCopyHead.headers.get("content-length")).toBe(String(jpegBytes.byteLength));
    expect((await afterCopyHead.arrayBuffer()).byteLength).toBe(0);
  });
});
