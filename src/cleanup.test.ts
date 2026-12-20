import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { db } from "./db/client";
import { passkeyLinks, sessions, uploads } from "./db/schema";
import { getEnv } from "./env";
import { sha256Hex } from "./lib/crypto";
import { createUpload } from "./mcp/tools/create-upload";
import { handleUploadPut, isUploadInFlight, mediaFilePath } from "./media/uploads";
import { runCleanup } from "./cleanup";

afterEach(() => {
  db.delete(uploads).run();
  const { stateDir } = getEnv();
  for (const name of readdirSync(stateDir)) {
    if (!name.startsWith("iherald.db")) {
      rmSync(mediaFilePath(name), { force: true });
    }
  }
});

describe("runCleanup", () => {
  test("deletes used links, expired unused links and expired sessions while keeping unused unexpired links and live sessions", async () => {
    db.delete(passkeyLinks).run();
    db.delete(sessions).run();

    const now = new Date("2026-12-20T20:00:00.000Z");
    const nowMs = now.getTime();

    const usedLinkHash = sha256Hex("used-link");
    const expiredUnusedLinkHash = sha256Hex("expired-unused-link");
    const liveUnusedLinkHash = sha256Hex("live-unused-link");
    const expiredSessionHash = sha256Hex("expired-session");
    const liveSessionHash = sha256Hex("live-session");

    db.insert(passkeyLinks)
      .values([
        {
          tokenHash: usedLinkHash,
          createdAt: nowMs - 5 * 60 * 1000,
          expiresAt: nowMs + 10 * 60 * 1000,
          usedAt: nowMs - 60 * 1000,
        },
        {
          tokenHash: expiredUnusedLinkHash,
          createdAt: nowMs - 20 * 60 * 1000,
          expiresAt: nowMs - 5 * 60 * 1000,
          usedAt: null,
        },
        {
          tokenHash: liveUnusedLinkHash,
          createdAt: nowMs - 5 * 60 * 1000,
          expiresAt: nowMs + 10 * 60 * 1000,
          usedAt: null,
        },
      ])
      .run();

    db.insert(sessions)
      .values([
        {
          tokenHash: expiredSessionHash,
          createdAt: nowMs - 31 * 24 * 60 * 60 * 1000,
          expiresAt: nowMs - 1000,
        },
        {
          tokenHash: liveSessionHash,
          createdAt: nowMs - 60 * 1000,
          expiresAt: nowMs + 30 * 24 * 60 * 60 * 1000,
        },
      ])
      .run();

    await runCleanup(now);

    const remainingLinks = db.select().from(passkeyLinks).all();
    expect(remainingLinks.map((row) => row.tokenHash)).toEqual([liveUnusedLinkHash]);

    const remainingSessions = db.select().from(sessions).all();
    expect(remainingSessions.map((row) => row.tokenHash)).toEqual([liveSessionHash]);
  });

  test("deletes an upload received 7 days and 1 second ago along with its file and .jpg copy while keeping one received 6 days ago", async () => {
    const now = new Date("2026-12-27T20:12:01.000Z");
    const nowMs = now.getTime();
    const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
    const sixDaysMs = 6 * 24 * 60 * 60 * 1000;

    const oldId = "OldUploadMediaId000001";
    const recentId = "RecentUploadMediaId001";

    db.insert(uploads)
      .values([
        {
          mediaId: oldId,
          uploadTokenHash: sha256Hex("old-upload-token"),
          fileName: "old.png",
          type: "image/png",
          extension: "png",
          linkExpiresAt: nowMs - sevenDaysMs,
          size: 12,
          receivedAt: nowMs - sevenDaysMs - 1_000,
          hasJpegCopy: true,
          createdAt: nowMs - sevenDaysMs - 60_000,
        },
        {
          mediaId: recentId,
          uploadTokenHash: sha256Hex("recent-upload-token"),
          fileName: "recent.png",
          type: "image/png",
          extension: "png",
          linkExpiresAt: nowMs - sixDaysMs,
          size: 12,
          receivedAt: nowMs - sixDaysMs,
          hasJpegCopy: true,
          createdAt: nowMs - sixDaysMs - 60_000,
        },
      ])
      .run();

    writeFileSync(mediaFilePath(`${oldId}.png`), "old-png-data");
    writeFileSync(mediaFilePath(`${oldId}.jpg`), "old-jpg-data");
    writeFileSync(mediaFilePath(`${recentId}.png`), "recent-png-data");
    writeFileSync(mediaFilePath(`${recentId}.jpg`), "recent-jpg-data");

    await runCleanup(now);

    const remaining = db.select().from(uploads).all();
    expect(remaining.map((row) => row.mediaId)).toEqual([recentId]);
    expect(existsSync(mediaFilePath(`${oldId}.png`))).toBe(false);
    expect(existsSync(mediaFilePath(`${oldId}.jpg`))).toBe(false);
    expect(existsSync(mediaFilePath(`${recentId}.png`))).toBe(true);
    expect(existsSync(mediaFilePath(`${recentId}.jpg`))).toBe(true);
  });

  test("deletes an expired upload with no file while keeping an expired upload with an in-flight PUT and an unexpired upload with no file", async () => {
    const now = new Date("2026-12-20T20:30:00.000Z");
    const nowMs = now.getTime();

    const expiredUnused = await createUpload(
      { file_name: "expired.png", type: "image/png" },
      { now: () => nowMs - 20 * 60 * 1000 },
    );
    const expiredInFlight = await createUpload(
      { file_name: "inflight.png", type: "image/png" },
      { now: () => nowMs - 20 * 60 * 1000 },
    );
    const unexpiredUnused = await createUpload(
      { file_name: "fresh.png", type: "image/png" },
      { now: () => nowMs - 5 * 60 * 1000 },
    );

    let streamStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      streamStarted = resolve;
    });
    let releaseStream!: () => void;
    const streamGate = new Promise<void>((resolve) => {
      releaseStream = resolve;
    });

    const inFlightStream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        streamStarted();
        await streamGate;
        controller.close();
      },
    });

    const inFlightToken = expiredInFlight.upload_url.split("/upload/")[1]!;
    const putPromise = handleUploadPut(
      new Request(expiredInFlight.upload_url, {
        method: "PUT",
        headers: { "content-type": "image/png" },
        body: inFlightStream,
      }),
      inFlightToken,
      { now: () => nowMs - 6 * 60 * 1000 },
    );

    try {
      await startedPromise;
      expect(isUploadInFlight(expiredInFlight.media_id)).toBe(true);

      await runCleanup(now);

      const remainingIds = db
        .select({ mediaId: uploads.mediaId })
        .from(uploads)
        .all()
        .map((row) => row.mediaId)
        .sort();
      expect(remainingIds).toEqual([expiredInFlight.media_id, unexpiredUnused.media_id].sort());
    } finally {
      releaseStream();
      const res = await putPromise;
      expect(res.status).toBe(201);
    }
  });
});
