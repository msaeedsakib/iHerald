import { eq } from "drizzle-orm";
import { readSessionCookie } from "../auth/guard";
import { SESSION_COOKIE } from "../auth/session";
import { db } from "../db/client";
import { sessions } from "../db/schema";
import { sha256Hex } from "../lib/crypto";

const CLEAR_SESSION_COOKIE = `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

export function handleGetSession(): Response {
  return Response.json({ signed_in: true });
}

export function handleSignOut(req: Request): Response {
  const token = readSessionCookie(req);
  if (token) {
    db.delete(sessions).where(eq(sessions.tokenHash, sha256Hex(token))).run();
  }

  return Response.json(
    { ok: true },
    {
      headers: {
        "Set-Cookie": CLEAR_SESSION_COOKIE,
      },
    },
  );
}
