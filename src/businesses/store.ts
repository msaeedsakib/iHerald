import { asc } from "drizzle-orm";
import { db } from "../db/client";
import { businesses } from "../db/schema";
import { decryptToken } from "../lib/token-crypto";

export type StoredBusiness = {
  id: number;
  name: string;
  token: string;
};

export function listBusinesses(): StoredBusiness[] {
  const rows = db
    .select({
      id: businesses.id,
      name: businesses.name,
      tokenCiphertext: businesses.tokenCiphertext,
    })
    .from(businesses)
    .orderBy(asc(businesses.createdAt), asc(businesses.id))
    .all();

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    token: decryptToken(row.tokenCiphertext),
  }));
}
