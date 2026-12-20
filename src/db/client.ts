import { Database } from "bun:sqlite";
import { join } from "node:path";
import { type BunSQLiteDatabase, drizzle } from "drizzle-orm/bun-sqlite";
import { getCliEnv } from "../env";
import * as schema from "./schema";

type AppDb = BunSQLiteDatabase<typeof schema>;

let instance: AppDb | null = null;

function openDb(): AppDb {
  if (!instance) {
    const { stateDir } = getCliEnv();
    const sqlite = new Database(join(stateDir, "iherald.db"), { create: true });
    sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    instance = drizzle({ client: sqlite, schema });
  }
  return instance;
}

// Lazily initializes SQLite so importing db never opens files before env checks run.
export const db: AppDb = new Proxy({} as AppDb, {
  get(_target, prop, receiver) {
    const target = openDb();
    const value = Reflect.get(target, prop, receiver);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
