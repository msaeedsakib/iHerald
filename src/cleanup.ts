import { rm } from "node:fs/promises";
import { and, eq, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import { db } from "./db/client";
import { passkeyLinks, sessions, uploads } from "./db/schema";
import { isUploadInFlight, mediaFilePath } from "./media/uploads";

const ONE_HOUR_MS = 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export async function runCleanup(now: Date = new Date()): Promise<void> {
  const nowMs = now.getTime();

  const expiredUploads = db
    .select({
      mediaId: uploads.mediaId,
      extension: uploads.extension,
    })
    .from(uploads)
    .where(and(isNotNull(uploads.receivedAt), lt(uploads.receivedAt, nowMs - SEVEN_DAYS_MS)))
    .all();

  for (const row of expiredUploads) {
    await rm(mediaFilePath(`${row.mediaId}.${row.extension}`), { force: true });
    if (row.extension !== "jpg") {
      await rm(mediaFilePath(`${row.mediaId}.jpg`), { force: true });
    }
    db.delete(uploads).where(eq(uploads.mediaId, row.mediaId)).run();
  }

  const expiredUnusedUploads = db
    .select({ mediaId: uploads.mediaId })
    .from(uploads)
    .where(and(isNull(uploads.receivedAt), lte(uploads.linkExpiresAt, nowMs)))
    .all();

  for (const row of expiredUnusedUploads) {
    if (isUploadInFlight(row.mediaId)) {
      continue;
    }
    db.delete(uploads)
      .where(and(eq(uploads.mediaId, row.mediaId), isNull(uploads.receivedAt)))
      .run();
  }

  db.delete(passkeyLinks)
    .where(or(isNotNull(passkeyLinks.usedAt), lte(passkeyLinks.expiresAt, nowMs)))
    .run();

  db.delete(sessions).where(lte(sessions.expiresAt, nowMs)).run();
}

async function runCleanupSafely(): Promise<void> {
  try {
    await runCleanup();
    console.log("Cleanup pass completed");
  } catch (error) {
    console.error("Cleanup pass failed:", error);
  }
}

export function startCleanup(): void {
  void runCleanupSafely();
  const timer = setInterval(() => {
    void runCleanupSafely();
  }, ONE_HOUR_MS);
  timer.unref();
}
