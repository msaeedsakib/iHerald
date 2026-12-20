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
