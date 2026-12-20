import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, rmSync, writeFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../db/client";
import { uploads } from "../db/schema";
import { getEnv } from "../env";
import { ToolError } from "../mcp/result";
import { createUpload } from "../mcp/tools/create-upload";
import { resolveMediaItems } from "./items";
import { handleUploadPut, mediaFilePath } from "./uploads";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

function extractToken(uploadUrl: string): string {
  return uploadUrl.split("/upload/")[1]!;
}

function listMediaFiles(mediaId: string): string[] {
  return readdirSync(getEnv().stateDir).filter((name) => name.startsWith(`${mediaId}.`));
}

function clearMediaFiles(): void {
  const { stateDir } = getEnv();
  for (const name of readdirSync(stateDir)) {
    if (!name.startsWith("iherald.db")) {
      rmSync(mediaFilePath(name), { force: true });
    }
  }
}

async function makePngBytes(width = 37, height = 23): Promise<Uint8Array<ArrayBuffer>> {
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

async function makeWebpBytes(width = 29, height = 19): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 47, g: 125, b: 85 },
    },
  })
    .webp()
    .toBuffer();
  return Uint8Array.from(buf);
}

async function uploadFixture(
  fileName: string,
  type: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime",
  bytes: Uint8Array<ArrayBuffer>,
  createdAt: number,
  receivedAt: number,
) {
  const created = await createUpload({ file_name: fileName, type }, { now: () => createdAt });
  const putRes = await handleUploadPut(
    new Request(created.upload_url, {
      method: "PUT",
      headers: { "content-type": type },
      body: bytes,
    }),
    extractToken(created.upload_url),
    { now: () => receivedAt },
  );
  expect(putRes.status).toBe(201);
  return created;
}

async function expectToolError(promise: Promise<unknown>, expectedMessage: string): Promise<void> {
  try {
    await promise;
    throw new Error(`Expected ToolError("${expectedMessage}"), but resolved`);
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    expect((error as ToolError).message).toBe(expectedMessage);
  }
}

afterEach(() => {
  db.delete(uploads).run();
  clearMediaFiles();
});

describe("resolveMediaItems", () => {
  test("a media id and the app's own /media/<id>.png URL resolve to the same upload URL with kind: image", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const pngUpload = await uploadFixture(
      "poster.png",
      "image/png",
      await makePngBytes(),
      createdAt,
      receivedAt,
    );
    const mp4Upload = await uploadFixture(
      "clip.mp4",
      "video/mp4",
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      createdAt,
      receivedAt,
    );

    const resolved = await resolveMediaItems(
      [pngUpload.media_id, pngUpload.url, mp4Upload.media_id],
      "facebook",
      { now: () => receivedAt + 1_000 },
    );

    expect(resolved).toEqual([
      { url: pngUpload.url, kind: "image", source: "upload" },
      { url: pngUpload.url, kind: "image", source: "upload" },
      { url: mp4Upload.url, kind: "video", source: "upload" },
    ]);
  });

  test("an unknown id, an upload received 7 days ago, an upload whose link expired without a file, and the string hello each throw Unknown media <id>", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");

    const unknownId = "4kQ9sV2mXr7Lp0bTz8NcYw";
    await expectToolError(
      resolveMediaItems([unknownId], "facebook", { now: () => receivedAt }),
      `Unknown media ${unknownId}`,
    );

    const aged = await uploadFixture(
      "old.png",
      "image/png",
      await makePngBytes(),
      createdAt,
      receivedAt,
    );
    await expectToolError(
      resolveMediaItems([aged.media_id], "facebook", { now: () => receivedAt + SEVEN_DAYS_MS }),
      `Unknown media ${aged.media_id}`,
    );
    await expectToolError(
      resolveMediaItems([aged.url], "facebook", { now: () => receivedAt + SEVEN_DAYS_MS }),
      `Unknown media ${aged.media_id}`,
    );

    const expiredUnused = await createUpload(
      { file_name: "never-sent.png", type: "image/png" },
      { now: () => createdAt },
    );
    await expectToolError(
      resolveMediaItems([expiredUnused.media_id], "instagram", {
        now: () => createdAt + FIFTEEN_MINUTES_MS,
      }),
      `Unknown media ${expiredUnused.media_id}`,
    );

    await expectToolError(
      resolveMediaItems(["hello"], "facebook", { now: () => receivedAt }),
      "Unknown media hello",
    );
  });

  test("an upload with no file and an unexpired link, and an upload whose PUT is in flight past its expiry, throw Media <id> has no file yet", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const expiresAt = createdAt + FIFTEEN_MINUTES_MS;

    const waiting = await createUpload(
      { file_name: "waiting.png", type: "image/png" },
      { now: () => createdAt },
    );
    await expectToolError(
      resolveMediaItems([waiting.media_id], "facebook", { now: () => expiresAt - 1_000 }),
      `Media ${waiting.media_id} has no file yet`,
    );

    const inFlight = await createUpload(
      { file_name: "streaming.png", type: "image/png" },
      { now: () => createdAt },
    );
    let currentMs = expiresAt - 1_000;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        markStarted();
        await gate;
        controller.enqueue(new Uint8Array([4, 5, 6]));
        controller.close();
      },
    });

    const putPromise = handleUploadPut(
      new Request(inFlight.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: stream,
      }),
      extractToken(inFlight.upload_url),
      { now: () => currentMs },
    );

    await started;
    currentMs = expiresAt + 5_000;

    await expectToolError(
      resolveMediaItems([inFlight.media_id], "instagram", { now: () => currentMs }),
      `Media ${inFlight.media_id} has no file yet`,
    );

    release();
    const putRes = await putPromise;
    expect(putRes.status).toBe(201);
  });

  test("http://example.com/a.jpg throws Media URLs must use https://", async () => {
    await expectToolError(
      resolveMediaItems(["http://example.com/a.jpg"], "facebook"),
      "Media URLs must use https://",
    );
  });

  test("https://example.com/a.png comes back unchanged with source: outside", async () => {
    const resolved = await resolveMediaItems(["https://example.com/a.png"], "instagram");
    expect(resolved).toEqual([
      {
        url: "https://example.com/a.png",
        kind: "unknown",
        source: "outside",
      },
    ]);
  });

  test("a PNG upload resolved for Instagram creates <id>.jpg with the same pixel dimensions, sets hasJpegCopy, returns the .jpg URL, and a second call does not convert again", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const pngUpload = await uploadFixture(
      "poster.png",
      "image/png",
      await makePngBytes(37, 23),
      createdAt,
      receivedAt,
    );

    const first = await resolveMediaItems([pngUpload.media_id], "instagram", {
      now: () => receivedAt + 1_000,
    });
    const expectedJpegUrl = `https://iherald.test/media/${pngUpload.media_id}.jpg`;
    expect(first).toEqual([{ url: expectedJpegUrl, kind: "image", source: "upload" }]);

    const row = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, pngUpload.media_id))
      .get();
    expect(row?.hasJpegCopy).toBe(true);

    const jpegPath = mediaFilePath(`${pngUpload.media_id}.jpg`);
    const firstJpegBytes = new Uint8Array(await Bun.file(jpegPath).arrayBuffer());
    const meta = await sharp(firstJpegBytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(37);
    expect(meta.height).toBe(23);

    writeFileSync(mediaFilePath(`${pngUpload.media_id}.png`), "not-a-png-anymore");

    const second = await resolveMediaItems([pngUpload.media_id], "instagram", {
      now: () => receivedAt + 2_000,
    });
    expect(second).toEqual([{ url: expectedJpegUrl, kind: "image", source: "upload" }]);
    const secondJpegBytes = new Uint8Array(await Bun.file(jpegPath).arrayBuffer());
    expect(secondJpegBytes).toEqual(firstJpegBytes);
  });

  test("a PNG upload resolved for Facebook returns its .png URL and makes no copy, while a WebP upload resolved for Facebook returns a .jpg URL", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const pngUpload = await uploadFixture(
      "poster.png",
      "image/png",
      await makePngBytes(24, 18),
      createdAt,
      receivedAt,
    );
    const webpUpload = await uploadFixture(
      "banner.webp",
      "image/webp",
      await makeWebpBytes(29, 19),
      createdAt,
      receivedAt,
    );

    const pngResolved = await resolveMediaItems([pngUpload.media_id], "facebook", {
      now: () => receivedAt + 1_000,
    });
    expect(pngResolved).toEqual([{ url: pngUpload.url, kind: "image", source: "upload" }]);
    expect(listMediaFiles(pngUpload.media_id)).toEqual([`${pngUpload.media_id}.png`]);
    const pngRow = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, pngUpload.media_id))
      .get();
    expect(pngRow?.hasJpegCopy).toBe(false);

    const webpResolved = await resolveMediaItems([webpUpload.media_id], "facebook", {
      now: () => receivedAt + 1_000,
    });
    expect(webpResolved).toEqual([
      {
        url: `https://iherald.test/media/${webpUpload.media_id}.jpg`,
        kind: "image",
        source: "upload",
      },
    ]);
    const webpRow = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, webpUpload.media_id))
      .get();
    expect(webpRow?.hasJpegCopy).toBe(true);

    const webpJpegMeta = await sharp(mediaFilePath(`${webpUpload.media_id}.jpg`)).metadata();
    expect(webpJpegMeta.format).toBe("jpeg");
    expect(webpJpegMeta.width).toBe(29);
    expect(webpJpegMeta.height).toBe(19);
  });

  test("an upload of type image/png holding bytes that are not an image throws Could not convert media <id> to JPEG, leaves no .jpg file, and keeps hasJpegCopy no", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const corrupt = await uploadFixture(
      "broken.png",
      "image/png",
      new TextEncoder().encode("definitely not a png image"),
      createdAt,
      receivedAt,
    );

    await expectToolError(
      resolveMediaItems([corrupt.media_id], "instagram", { now: () => receivedAt + 1_000 }),
      `Could not convert media ${corrupt.media_id} to JPEG`,
    );

    expect(listMediaFiles(corrupt.media_id)).toEqual([`${corrupt.media_id}.png`]);
    const row = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, corrupt.media_id))
      .get();
    expect(row?.hasJpegCopy).toBe(false);
  });
});
