import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { runMigrations } from "../db/migrate";
import { passkeyLinks } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { createPasskeyLink, formatPasskeyLinkOutput } from "./passkey-link";

describe("passkey-link CLI", () => {
  test("stores a 15-minute expiry in UTC and only the SHA-256 hash of the printed token", async () => {
    const created = new Date("2026-12-20T19:42:00.000Z");
    const expectedExpiry = new Date("2026-12-20T19:57:00.000Z");

    const result = await createPasskeyLink(created);
    const output = formatPasskeyLinkOutput(result.url);

    expect(result.token).toMatch(/^[0-9A-Za-z]{32}$/);
    expect(result.url).toBe(`https://iherald.test/passkey/${result.token}`);
    expect(output).toBe(
      `https://iherald.test/passkey/${result.token}\nExpires in 15 minutes (works once).\n`,
    );

    const tokenHash = sha256Hex(result.token);
    const byHash = db
      .select()
      .from(passkeyLinks)
      .where(eq(passkeyLinks.tokenHash, tokenHash))
      .all();
    expect(byHash).toHaveLength(1);
    expect(byHash[0]?.createdAt).toBe(created.getTime());
    expect(byHash[0]?.expiresAt).toBe(expectedExpiry.getTime());
    expect(byHash[0]?.usedAt).toBeNull();

    const byRawToken = db
      .select()
      .from(passkeyLinks)
      .where(eq(passkeyLinks.tokenHash, result.token))
      .all();
    expect(byRawToken).toHaveLength(0);
  });

  test("writes an error naming PUBLIC_URL to stderr, exits non-zero and stores no link when PUBLIC_URL is unset", async () => {
    const stateDir = mkdtempSync(join(tmpdir(), "iherald-passkey-cli-test-"));
    try {
      runMigrations(stateDir);

      const childEnv: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) {
        if (key !== "PUBLIC_URL" && value !== undefined) {
          childEnv[key] = value;
        }
      }
      childEnv.STATE_DIR = stateDir;

      const scriptPath = resolve(import.meta.dir, "passkey-link.ts");
      const proc = Bun.spawn([process.execPath, scriptPath], {
        env: childEnv,
        stdout: "pipe",
        stderr: "pipe",
      });

      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ]);

      expect(exitCode).not.toBe(0);
      expect(stdout).toBe("");
      expect(stderr).toContain("PUBLIC_URL");

      const sqlite = new Database(join(stateDir, "iherald.db"));
      try {
        const row = sqlite.query<{ count: number }, []>(
          "SELECT COUNT(*) AS count FROM passkey_links",
        ).get();
        expect(row?.count).toBe(0);
      } finally {
        sqlite.close();
      }
    } finally {
      rmSync(stateDir, { recursive: true, force: true });
    }
  });
});
