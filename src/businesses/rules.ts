import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { businesses } from "../db/schema";

export const SHIELD_COLOURS = [
  "#2A4B9B", // azure
  "#2F7D55", // vert
  "#6B3F8F", // purpure
  "#A35A1F", // tenné
  "#1C1F26", // sable
] as const;

export type ShieldColour = (typeof SHIELD_COLOURS)[number];

export function shieldColourForId(id: number): ShieldColour {
  return SHIELD_COLOURS[(id - 1) % SHIELD_COLOURS.length]!;
}

export function checkBusinessName(
  name: string,
  exceptId?: number,
): "invalid" | "duplicate" | null {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > 60) {
    return "invalid";
  }

  const target = trimmed.toLowerCase();
  const rows = db
    .select({ id: businesses.id, name: businesses.name })
    .from(businesses)
    .all();

  const match = rows.find((row) => row.id !== exceptId && row.name.toLowerCase() === target);
  return match ? "duplicate" : null;
}

export function findBusinessByTokenHash(hash: string): { id: number; name: string } | undefined {
  return db
    .select({ id: businesses.id, name: businesses.name })
    .from(businesses)
    .where(eq(businesses.tokenHash, hash))
    .get();
}
