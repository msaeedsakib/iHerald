import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, rmSync, statSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { uploads } from "../db/schema";
import { getEnv } from "../env";
import { createUpload } from "../mcp/tools/create-upload";
import { MAX_UPLOAD_BYTES, handleUploadPut, mediaFilePath } from "./uploads";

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

afterEach(() => {
  db.delete(uploads).run();
  clearMediaFiles();
});

describe("handleUploadPut", () => {
  test("a valid PUT answers 201 with media_id and url, writes <mediaId>.png with the exact bytes, records size and receivedAt, and a second PUT to the same link answers 404", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const receivedAt = Date.parse("2026-12-20T20:12:00.000Z");
    const created = await createUpload(
      { file_name: "launch-poster.png", type: "image/png" },
      { now: () => createdAt },
    );
    const token = extractToken(created.upload_url);
    const bodyBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

    const first = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "IMAGE/PNG; charset=binary" },
        body: bodyBytes,
      }),
      token,
      { now: () => receivedAt },
    );

    expect(first.status).toBe(201);
    expect(await first.json()).toEqual({
      media_id: created.media_id,
      url: created.url,
    });

    const saved = new Uint8Array(await Bun.file(mediaFilePath(`${created.media_id}.png`)).arrayBuffer());
    expect(saved).toEqual(bodyBytes);
    expect(listMediaFiles(created.media_id)).toEqual([`${created.media_id}.png`]);

    const row = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, created.media_id))
      .get();
    expect(row?.size).toBe(bodyBytes.byteLength);
    expect(row?.receivedAt).toBe(receivedAt);

    const second = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: new Uint8Array([9, 9, 9]),
      }),
      token,
      { now: () => receivedAt + 1_000 },
    );
    expect(second.status).toBe(404);

    const unknown = await handleUploadPut(
      new Request("https://iherald.test/upload/unknown", {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: new Uint8Array([9, 9, 9]),
      }),
      "unknown",
      { now: () => receivedAt + 1_000 },
    );
    expect(unknown.status).toBe(404);
  });

  test("a PUT with Content-Type image/jpeg to an image/png upload answers 415, writes nothing, and a correct PUT afterwards succeeds", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const created = await createUpload(
      { file_name: "launch-poster.png", type: "image/png" },
      { now: () => createdAt },
    );
    const token = extractToken(created.upload_url);

    const wrongType = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/jpeg" },
        body: new Uint8Array([1, 2, 3]),
      }),
      token,
      { now: () => createdAt + 1_000 },
    );

    expect(wrongType.status).toBe(415);
    expect(listMediaFiles(created.media_id)).toEqual([]);

    const retry = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: new Uint8Array([4, 5, 6, 7]),
      }),
      token,
      { now: () => createdAt + 2_000 },
    );

    expect(retry.status).toBe(201);
    expect(listMediaFiles(created.media_id)).toEqual([`${created.media_id}.png`]);
  });

  test("a streamed body of 314,572,800 bytes is accepted, while one of 314,572,801 bytes answers 413, leaves no file, and leaves the link usable", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const created = await createUpload(
      { file_name: "launch.mp4", type: "video/mp4" },
      { now: () => createdAt },
    );
    const token = extractToken(created.upload_url);

    const oneMiB = new Uint8Array(1024 * 1024);
    const makeStream = (totalBytes: number): ReadableStream<Uint8Array> => {
      let remaining = totalBytes;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (remaining <= 0) {
            controller.close();
            return;
          }
          if (remaining >= oneMiB.byteLength) {
            remaining -= oneMiB.byteLength;
            controller.enqueue(oneMiB);
          } else {
            const tail = oneMiB.subarray(0, remaining);
            remaining = 0;
            controller.enqueue(tail);
          }
        },
      });
    };

    const tooLarge = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "video/mp4" },
        body: makeStream(MAX_UPLOAD_BYTES + 1),
      }),
      token,
      { now: () => createdAt + 1_000 },
    );

    expect(tooLarge.status).toBe(413);
    expect(listMediaFiles(created.media_id)).toEqual([]);

    const rowAfterReject = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, created.media_id))
      .get();
    expect(rowAfterReject?.receivedAt).toBeNull();
    expect(rowAfterReject?.size).toBeNull();

    const exactLimit = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "video/mp4" },
        body: makeStream(MAX_UPLOAD_BYTES),
      }),
      token,
      { now: () => createdAt + 2_000 },
    );

    expect(exactLimit.status).toBe(201);
    expect(statSync(mediaFilePath(`${created.media_id}.mp4`)).size).toBe(MAX_UPLOAD_BYTES);

    const rowAfterAccept = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, created.media_id))
      .get();
    expect(rowAfterAccept?.size).toBe(MAX_UPLOAD_BYTES);
    expect(rowAfterAccept?.receivedAt).toBe(createdAt + 2_000);
  });

  test("an empty body answers 400 and the link stays usable", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const created = await createUpload(
      { file_name: "empty.png", type: "image/png" },
      { now: () => createdAt },
    );
    const token = extractToken(created.upload_url);

    const emptyRes = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: new Uint8Array(0),
      }),
      token,
      { now: () => createdAt + 1_000 },
    );

    expect(emptyRes.status).toBe(400);
    expect(listMediaFiles(created.media_id)).toEqual([]);

    const retry = await handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: new Uint8Array([1, 2, 3]),
      }),
      token,
      { now: () => createdAt + 2_000 },
    );

    expect(retry.status).toBe(201);
  });

  test("a PUT starting exactly at linkExpiresAt answers 404, while a PUT that starts before linkExpiresAt and finishes after it answers 201", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const expiresAt = Date.parse("2026-12-20T20:25:00.000Z");

    const expiredUpload = await createUpload(
      { file_name: "expired.png", type: "image/png" },
      { now: () => createdAt },
    );
    const expiredRes = await handleUploadPut(
      new Request(expiredUpload.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: new Uint8Array([1, 2, 3]),
      }),
      extractToken(expiredUpload.upload_url),
      { now: () => expiresAt },
    );
    expect(expiredRes.status).toBe(404);
    expect(listMediaFiles(expiredUpload.media_id)).toEqual([]);

    const inTimeUpload = await createUpload(
      { file_name: "slow.png", type: "image/png" },
      { now: () => createdAt },
    );

    let currentMs = expiresAt - 1_000;
    let firstChunkPulled!: () => void;
    const started = new Promise<void>((resolve) => {
      firstChunkPulled = resolve;
    });
    let releaseRest!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseRest = resolve;
    });

    const slowStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new Uint8Array([10, 20]));
        firstChunkPulled();
        await gate;
        controller.enqueue(new Uint8Array([30, 40]));
        controller.close();
      },
    });

    const putPromise = handleUploadPut(
      new Request(inTimeUpload.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: slowStream,
      }),
      extractToken(inTimeUpload.upload_url),
      { now: () => currentMs },
    );

    await started;
    currentMs = expiresAt + 5_000;
    releaseRest();

    const slowRes = await putPromise;
    expect(slowRes.status).toBe(201);

    const saved = new Uint8Array(
      await Bun.file(mediaFilePath(`${inTimeUpload.media_id}.png`)).arrayBuffer(),
    );
    expect(saved).toEqual(new Uint8Array([10, 20, 30, 40]));

    const row = db
      .select()
      .from(uploads)
      .where(eq(uploads.mediaId, inTimeUpload.media_id))
      .get();
    expect(row?.receivedAt).toBe(expiresAt + 5_000);
  });

  test("two PUTs streaming at once give one 201 and one 404, and exactly one file remains", async () => {
    const createdAt = Date.parse("2026-12-20T20:10:00.000Z");
    const created = await createUpload(
      { file_name: "race.png", type: "image/png" },
      { now: () => createdAt },
    );
    const token = extractToken(created.upload_url);

    let firstStarted!: () => void;
    const firstStartedPromise = new Promise<void>((resolve) => {
      firstStarted = resolve;
    });
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    let secondStarted!: () => void;
    const secondStartedPromise = new Promise<void>((resolve) => {
      secondStarted = resolve;
    });
    let releaseSecond!: () => void;
    const secondGate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });

    const streamA = new ReadableStream<Uint8Array>({
      async pull(controller) {
        controller.enqueue(new TextEncoder().encode("first-"));
        firstStarted();
        await firstGate;
        controller.enqueue(new TextEncoder().encode("winner"));
        controller.close();
      },
    });

    const streamB = new ReadableStream<Uint8Array>({
      async pull(controller) {
        controller.enqueue(new TextEncoder().encode("second-"));
        secondStarted();
        await secondGate;
        controller.enqueue(new TextEncoder().encode("loser"));
        controller.close();
      },
    });

    const putA = handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: streamA,
      }),
      token,
      { now: () => createdAt + 1_000 },
    );

    const putB = handleUploadPut(
      new Request(created.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: streamB,
      }),
      token,
      { now: () => createdAt + 1_000 },
    );

    await Promise.all([firstStartedPromise, secondStartedPromise]);

    releaseFirst();
    const resA = await putA;
    releaseSecond();
    const resB = await putB;

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(404);

    expect(listMediaFiles(created.media_id)).toEqual([`${created.media_id}.png`]);
    const content = await Bun.file(mediaFilePath(`${created.media_id}.png`)).text();
    expect(content).toBe("first-winner");
  });
});
