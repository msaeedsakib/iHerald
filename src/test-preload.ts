import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runMigrations } from "./db/migrate";
import { resetEnvCache } from "./env";

const stateDir = mkdtempSync(join(tmpdir(), "iherald-test-"));

process.env.PUBLIC_URL = "https://iherald.test";
process.env.TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.STATE_DIR = stateDir;
process.env.PORT = "4000";

resetEnvCache();
runMigrations(stateDir);

process.on("exit", () => {
  rmSync(stateDir, { recursive: true, force: true });
});
