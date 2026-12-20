import { asc, eq } from "drizzle-orm";
import { type TokenStatus, checkToken } from "../businesses/check-token";
import {
  SHIELD_COLOURS,
  checkBusinessName,
  findBusinessByTokenHash,
  shieldColourForId,
} from "../businesses/rules";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { decryptToken, encryptToken } from "../lib/token-crypto";
import { dropPageCache } from "../meta/page-cache";

export type BusinessPageItem = {
  id: string;
  name: string;
  instagram_username: string | null;
};

export type BusinessTokenStatus =
  | { state: "ok"; pages: BusinessPageItem[] }
  | { state: "rejected"; message: string }
  | { state: "unreachable" };

export type BusinessListItem = {
  id: number;
  name: string;
  token_ending: string;
  shield_colour: string;
  status: BusinessTokenStatus;
};

function toBusinessTokenStatus(status: TokenStatus): BusinessTokenStatus {
  if (status.state === "ok") {
    return {
      state: "ok",
      pages: status.pages.map((page) => ({
        id: page.id,
        name: page.name,
        instagram_username: page.instagram_business_account?.username ?? null,
      })),
    };
  }
  return status;
}

export async function handleListBusinesses(): Promise<Response> {
  const rows = db
    .select()
    .from(businesses)
    .orderBy(asc(businesses.createdAt), asc(businesses.id))
    .all();

  if (rows.length === 0) {
    return Response.json([]);
  }

  const items: BusinessListItem[] = await Promise.all(
    rows.map(async (row) => {
      const token = decryptToken(row.tokenCiphertext);
      const status = await checkToken(token);
      return {
        id: row.id,
        name: row.name,
        token_ending: row.tokenEnding,
        shield_colour: row.shieldColour,
        status: toBusinessTokenStatus(status),
      };
    }),
  );

  return Response.json(items);
}

export type CreateBusinessPageItem = {
  name: string;
  instagram_username: string | null;
};

export type CreateBusinessResponse = {
  id: number;
  name: string;
  pages: CreateBusinessPageItem[];
};

export async function handleCreateBusiness(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_name" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "invalid_name" }, { status: 400 });
  }

  const rawName = "name" in body && typeof body.name === "string" ? body.name : "";
  const rawToken = "token" in body && typeof body.token === "string" ? body.token : "";
  const name = rawName.trim();
  const token = rawToken.trim();

  const nameCheck = checkBusinessName(name);
  if (nameCheck === "invalid" || token.length === 0) {
    return Response.json({ error: "invalid_name" }, { status: 400 });
  }
  if (nameCheck === "duplicate") {
    return Response.json({ error: "duplicate_name" }, { status: 400 });
  }

  const tokenHash = sha256Hex(token);
  const existingByToken = findBusinessByTokenHash(tokenHash);
  if (existingByToken) {
    return Response.json(
      { error: "duplicate_token", name: existingByToken.name },
      { status: 409 },
    );
  }

  const status = await checkToken(token);
  if (status.state === "rejected") {
    return Response.json({ error: "meta_rejected", message: status.message }, { status: 422 });
  }
  if (status.state === "unreachable") {
    return Response.json({ error: "unreachable" }, { status: 502 });
  }

  const tokenCiphertext = encryptToken(token);
  const tokenEnding = token.slice(-4);
  const createdAt = Date.now();

  let savedId: number;
  try {
    savedId = db.transaction((tx) => {
      const inserted = tx
        .insert(businesses)
        .values({
          name,
          tokenCiphertext,
          tokenHash,
          tokenEnding,
          shieldColour: SHIELD_COLOURS[0],
          createdAt,
        })
        .returning({ id: businesses.id })
        .get();

      const shieldColour = shieldColourForId(inserted.id);
      tx.update(businesses).set({ shieldColour }).where(eq(businesses.id, inserted.id)).run();

      return inserted.id;
    });
  } catch (error) {
    const duplicateToken = findBusinessByTokenHash(tokenHash);
    if (duplicateToken) {
      return Response.json(
        { error: "duplicate_token", name: duplicateToken.name },
        { status: 409 },
      );
    }
    if (checkBusinessName(name) === "duplicate") {
      return Response.json({ error: "duplicate_name" }, { status: 400 });
    }
    throw error;
  }

  const responseBody: CreateBusinessResponse = {
    id: savedId,
    name,
    pages: status.pages.map((page) => ({
      name: page.name,
      instagram_username: page.instagram_business_account?.username ?? null,
    })),
  };

  return Response.json(responseBody, { status: 201 });
}

function parseBusinessId(rawId: string): number | null {
  if (!/^[1-9]\d*$/.test(rawId)) {
    return null;
  }
  const id = Number(rawId);
  return Number.isSafeInteger(id) ? id : null;
}

export async function handleRenameBusiness(request: Request, rawId: string): Promise<Response> {
  const id = parseBusinessId(rawId);
  if (id === null) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const existing = db
    .select({ id: businesses.id })
    .from(businesses)
    .where(eq(businesses.id, id))
    .get();
  if (!existing) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_name" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "invalid_name" }, { status: 400 });
  }

  const rawName = "name" in body && typeof body.name === "string" ? body.name : "";
  const name = rawName.trim();

  const nameCheck = checkBusinessName(name, id);
  if (nameCheck === "invalid") {
    return Response.json({ error: "invalid_name" }, { status: 400 });
  }
  if (nameCheck === "duplicate") {
    return Response.json({ error: "duplicate_name" }, { status: 400 });
  }

  let updated: { id: number; name: string } | undefined;
  try {
    updated = db
      .update(businesses)
      .set({ name })
      .where(eq(businesses.id, id))
      .returning({ id: businesses.id, name: businesses.name })
      .get();
  } catch (error) {
    if (checkBusinessName(name, id) === "duplicate") {
      return Response.json({ error: "duplicate_name" }, { status: 400 });
    }
    throw error;
  }

  if (!updated) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  return Response.json({ id: updated.id, name: updated.name });
}

export async function handleReplaceBusinessToken(
  request: Request,
  rawId: string,
): Promise<Response> {
  const id = parseBusinessId(rawId);
  if (id === null) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const existing = db
    .select({ id: businesses.id })
    .from(businesses)
    .where(eq(businesses.id, id))
    .get();
  if (!existing) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "empty_token" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "empty_token" }, { status: 400 });
  }

  const rawToken = "token" in body && typeof body.token === "string" ? body.token : "";
  const token = rawToken.trim();
  if (token.length === 0) {
    return Response.json({ error: "empty_token" }, { status: 400 });
  }

  const tokenHash = sha256Hex(token);
  const existingByToken = findBusinessByTokenHash(tokenHash);
  if (existingByToken && existingByToken.id !== id) {
    return Response.json(
      { error: "duplicate_token", name: existingByToken.name },
      { status: 409 },
    );
  }

  const status = await checkToken(token);
  if (status.state === "rejected") {
    return Response.json({ error: "meta_rejected", message: status.message }, { status: 422 });
  }
  if (status.state === "unreachable") {
    return Response.json({ error: "unreachable" }, { status: 502 });
  }

  const tokenCiphertext = encryptToken(token);
  const tokenEnding = token.slice(-4);

  let updated: { id: number; tokenEnding: string } | undefined;
  try {
    updated = db
      .update(businesses)
      .set({ tokenCiphertext, tokenHash, tokenEnding })
      .where(eq(businesses.id, id))
      .returning({ id: businesses.id, tokenEnding: businesses.tokenEnding })
      .get();
  } catch (error) {
    const duplicate = findBusinessByTokenHash(tokenHash);
    if (duplicate && duplicate.id !== id) {
      return Response.json(
        { error: "duplicate_token", name: duplicate.name },
        { status: 409 },
      );
    }
    throw error;
  }

  if (!updated) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  dropPageCache();

  return Response.json({ id: updated.id, token_ending: updated.tokenEnding });
}

export function handleDeleteBusiness(rawId: string): Response {
  const id = parseBusinessId(rawId);
  if (id === null) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const deleted = db
    .delete(businesses)
    .where(eq(businesses.id, id))
    .returning({ id: businesses.id })
    .get();

  if (!deleted) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  dropPageCache();

  return Response.json({ ok: true });
}
