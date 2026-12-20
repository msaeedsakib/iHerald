import { asc, eq } from "drizzle-orm";
import { db } from "../db/client";
import { accessKeys } from "../db/schema";
import { getEnv } from "../env";
import { randomBase62, sha256Hex } from "../lib/crypto";

const KEY_PREFIX = "ihk_";
const KEY_RANDOM_LENGTH = 28;
const MAX_NAME_LENGTH = 60;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function handleListKeys(): Response {
  const { publicUrl } = getEnv();
  const rows = db
    .select({
      id: accessKeys.id,
      name: accessKeys.name,
      createdAt: accessKeys.createdAt,
      lastUsedAt: accessKeys.lastUsedAt,
    })
    .from(accessKeys)
    .orderBy(asc(accessKeys.createdAt), asc(accessKeys.id))
    .all();

  return Response.json(
    {
      mcp_url: `${publicUrl}/mcp`,
      keys: rows.map((row) => ({
        id: row.id,
        name: row.name,
        created_at: new Date(row.createdAt).toISOString(),
        last_used_at: row.lastUsedAt === null ? null : new Date(row.lastUsedAt).toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function handleCreateKey(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "invalid name" }, { status: 400 });
  }

  if (!isRecord(body) || typeof body.name !== "string") {
    return Response.json({ error: "invalid name" }, { status: 400 });
  }

  const name = body.name.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    return Response.json({ error: "invalid name" }, { status: 400 });
  }

  const key = `${KEY_PREFIX}${randomBase62(KEY_RANDOM_LENGTH)}`;
  const keyHash = sha256Hex(key);
  const createdAt = Date.now();

  const inserted = db
    .insert(accessKeys)
    .values({
      name,
      keyHash,
      createdAt,
      lastUsedAt: null,
    })
    .returning({
      id: accessKeys.id,
      name: accessKeys.name,
    })
    .get();

  return Response.json(
    {
      id: inserted.id,
      name: inserted.name,
      key,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } },
  );
}

export function handleDeleteKey(rawId: string): Response {
  if (!/^[1-9]\d*$/.test(rawId)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const id = Number(rawId);
  if (!Number.isSafeInteger(id)) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const deleted = db
    .delete(accessKeys)
    .where(eq(accessKeys.id, id))
    .returning({ id: accessKeys.id })
    .get();

  if (!deleted) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  return Response.json({ ok: true });
}
