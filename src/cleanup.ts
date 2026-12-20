import { isNotNull, lte, or } from "drizzle-orm";
import { db } from "./db/client";
import { passkeyLinks, sessions } from "./db/schema";

const ONE_HOUR_MS = 60 * 60 * 1000;

export async function runCleanup(now: Date = new Date()): Promise<void> {
  const nowMs = now.getTime();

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
