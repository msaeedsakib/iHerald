import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EnvError, parseEnv } from "./env";

function makeBaseEnv(): { env: Record<string, string>; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "iherald-env-test-"));
  return {
    env: {
      PUBLIC_URL: "https://iherald.test/",
      TOKEN_KEY: Buffer.alloc(32, 1).toString("base64"),
      STATE_DIR: dir,
      PORT: "4000",
    },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

describe("environment validation", () => {
  test("refuses a TOKEN_KEY decoding to 31 or 33 bytes and accepts 32 bytes", () => {
    const { env, cleanup } = makeBaseEnv();
    try {
      const key31 = Buffer.alloc(31, 1).toString("base64");
      const key32 = Buffer.alloc(32, 1).toString("base64");
      const key33 = Buffer.alloc(33, 1).toString("base64");

      expect(() => parseEnv({ ...env, TOKEN_KEY: key31 })).toThrow(EnvError);
      expect(() => parseEnv({ ...env, TOKEN_KEY: key31 })).toThrow(/TOKEN_KEY/);

      expect(() => parseEnv({ ...env, TOKEN_KEY: key33 })).toThrow(EnvError);
      expect(() => parseEnv({ ...env, TOKEN_KEY: key33 })).toThrow(/TOKEN_KEY/);

      const parsed = parseEnv({ ...env, TOKEN_KEY: key32 });
      expect(parsed.tokenKey.byteLength).toBe(32);
    } finally {
      cleanup();
    }
  });

  test("refuses a missing PUBLIC_URL with an error naming PUBLIC_URL", () => {
    const { env, cleanup } = makeBaseEnv();
    try {
      const { PUBLIC_URL: _omitted, ...withoutPublicUrl } = env;
      expect(() => parseEnv(withoutPublicUrl)).toThrow(EnvError);
      expect(() => parseEnv(withoutPublicUrl)).toThrow(/PUBLIC_URL/);
    } finally {
      cleanup();
    }
  });
});
