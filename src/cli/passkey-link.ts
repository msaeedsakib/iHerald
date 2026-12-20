import { EnvError, getCliEnv } from "../env";
import { passkeyLinks } from "../db/schema";
import { randomBase62, sha256Hex } from "../lib/crypto";

const PASSKEY_LINK_TTL_MS = 15 * 60 * 1000;

export function formatPasskeyLinkOutput(url: string): string {
  return `${url}\nExpires in 15 minutes (works once).\n`;
}

// Loads db dynamically after getCliEnv() so missing env vars hit CLI error handling.
export async function createPasskeyLink(
  now: Date = new Date(),
): Promise<{ token: string; url: string; createdAt: number; expiresAt: number }> {
  const { publicUrl } = getCliEnv();
  const { db } = await import("../db/client");

  const token = randomBase62(32);
  const tokenHash = sha256Hex(token);
  const createdAt = now.getTime();
  const expiresAt = createdAt + PASSKEY_LINK_TTL_MS;

  db.insert(passkeyLinks)
    .values({
      tokenHash,
      createdAt,
      expiresAt,
    })
    .run();

  return {
    token,
    url: `${publicUrl}/passkey/${token}`,
    createdAt,
    expiresAt,
  };
}

if (import.meta.main) {
  try {
    const { url } = await createPasskeyLink();
    process.stdout.write(formatPasskeyLinkOutput(url));
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}
