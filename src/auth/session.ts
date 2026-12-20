import { db } from "../db/client";
import { sessions } from "../db/schema";
import { randomBase62, sha256Hex } from "../lib/crypto";

export const SESSION_COOKIE = "iherald_session";

const SESSION_DURATION_SECONDS = 30 * 24 * 60 * 60;

export function createSession(now: Date = new Date()): { token: string; cookie: string } {
  const token = randomBase62(32);
  const tokenHash = sha256Hex(token);
  const createdAt = now.getTime();
  const expiresAt = createdAt + SESSION_DURATION_SECONDS * 1000;

  db.insert(sessions)
    .values({
      tokenHash,
      createdAt,
      expiresAt,
    })
    .run();

  const cookie = `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DURATION_SECONDS}`;
  return { token, cookie };
}
