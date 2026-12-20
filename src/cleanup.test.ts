import { describe, expect, test } from "bun:test";
import { db } from "./db/client";
import { passkeyLinks, sessions } from "./db/schema";
import { sha256Hex } from "./lib/crypto";
import { runCleanup } from "./cleanup";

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
});
