import { Database } from "bun:sqlite";
import { join, resolve } from "node:path";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import { EnvError, getStateDir } from "../env";
import * as schema from "./schema";

const migrationsFolder = resolve(import.meta.dir, "../../drizzle");

export function runMigrations(stateDir: string): void {
  const sqlite = new Database(join(stateDir, "iherald.db"), { create: true });
  try {
    sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    const migrationDb = drizzle({ client: sqlite, schema });
    migrate(migrationDb, { migrationsFolder });
  } finally {
    sqlite.close();
  }
}

if (import.meta.main) {
  try {
    const stateDir = getStateDir();
    runMigrations(stateDir);
  } catch (error) {
    if (error instanceof EnvError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}
