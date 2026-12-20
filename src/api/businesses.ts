import { asc } from "drizzle-orm";
import { type TokenStatus, checkToken } from "../businesses/check-token";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { decryptToken } from "../lib/token-crypto";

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
