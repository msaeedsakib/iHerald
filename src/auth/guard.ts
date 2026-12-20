import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { sessions } from "../db/schema";
import { getEnv } from "../env";
import { sha256Hex } from "../lib/crypto";
import { SESSION_COOKIE } from "./session";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function readSessionCookie(req: Request): string | null {
  const header = req.headers.get("cookie");
  if (!header) {
    return null;
  }

  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    if (name === SESSION_COOKIE) {
      const value = part.slice(separator + 1).trim();
      return value || null;
    }
  }

  return null;
}

function isJsonContentType(header: string | null): boolean {
  if (!header) {
    return false;
  }
  const mediaType = header.split(";")[0]?.trim().toLowerCase();
  return mediaType === "application/json";
}

function hasValidOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) {
    return false;
  }
  const expectedOrigin = new URL(getEnv().publicUrl).origin;
  return origin === expectedOrigin;
}

export function withApi(
  handler: (req: Request) => Response | Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const token = readSessionCookie(req);
    if (!token) {
      return Response.json({ error: "unauthenticated" }, { status: 401 });
    }

    const session = db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, sha256Hex(token)))
      .get();

    if (!session || Date.now() >= session.expiresAt) {
      return Response.json({ error: "unauthenticated" }, { status: 401 });
    }

    if (MUTATING_METHODS.has(req.method.toUpperCase())) {
      if (!isJsonContentType(req.headers.get("content-type")) || !hasValidOrigin(req)) {
        return Response.json({ error: "invalid origin" }, { status: 403 });
      }
    }

    return await handler(req);
  };
}
