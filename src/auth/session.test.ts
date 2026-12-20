import { describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { sessions } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { createSession } from "./session";

describe("createSession", () => {
  test("stores a 30-day expiry in UTC and only the SHA-256 hash of the token", () => {
    const created = new Date("2026-12-20T19:45:00.000Z");
    const expectedExpiry = new Date("2027-01-19T19:45:00.000Z");

    const { token, cookie } = createSession(created);
    const tokenHash = sha256Hex(token);

    expect(token).toMatch(/^[0-9A-Za-z]{32}$/);
    expect(cookie).toBe(
      `iherald_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`,
    );

    const byHash = db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash)).all();
    expect(byHash).toHaveLength(1);
    expect(byHash[0]?.createdAt).toBe(created.getTime());
    expect(byHash[0]?.expiresAt).toBe(expectedExpiry.getTime());

    const byRawToken = db.select().from(sessions).where(eq(sessions.tokenHash, token)).all();
    expect(byRawToken).toHaveLength(0);
  });
});
