import "server-only";
import path from "node:path";
import fs from "node:fs";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { config } from "../config";

export type DB = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type DbOrTx = DB | Tx;

type DbState = { db: DB; driver: "postgres" | "pglite"; ready: Promise<void>; close: () => Promise<void> };

const g = globalThis as unknown as { __sandoraDb?: DbState };

function migrationsFolder() {
  return path.join(process.cwd(), "drizzle");
}

async function createState(): Promise<DbState> {
  const cfg = config();
  if (cfg.db.url) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = new Pool({ connectionString: cfg.db.url, max: Number(process.env.DATABASE_POOL_MAX ?? 10) });
    const db = drizzle(pool, { schema });
    const ready = migrate(db, { migrationsFolder: migrationsFolder() });
    return { db, driver: "postgres", ready, close: () => pool.end() };
  }
  // Zero-setup local development: embedded Postgres (PGlite, WASM) persisted to a local folder.
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = cfg.db.pgliteDir;
  if (!dir.startsWith("memory://")) fs.mkdirSync(path.resolve(dir), { recursive: true });
  const client = new PGlite(dir.startsWith("memory://") ? dir : path.resolve(dir));
  const db = drizzle(client, { schema }) as unknown as DB;
  const ready = migrate(db as never, { migrationsFolder: migrationsFolder() });
  return { db, driver: "pglite", ready, close: () => client.close() };
}

let initPromise: Promise<DbState> | null = null;

async function init(): Promise<DbState> {
  if (g.__sandoraDb) return g.__sandoraDb;
  const state = await createState();
  await state.ready;
  const { seed } = await import("./seed");
  await seed(state.db);
  g.__sandoraDb = state;
  // Non-blocking start-up work (MCP discovery, first-party benchmarks). Skipped in unit tests.
  if (process.env.SANDORA_SKIP_BOOT_TASKS !== "true") {
    setTimeout(() => {
      import("../bootstrap")
        .then((m) => m.bootstrap())
        .catch((err) => console.error("[sandora] bootstrap failed", err));
    }, 500);
  }
  return state;
}

/** Returns a migrated, seeded database handle (singleton per server process). */
export async function getDb(): Promise<DB> {
  if (g.__sandoraDb) return g.__sandoraDb.db;
  if (!initPromise) {
    initPromise = init().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return (await initPromise).db;
}

export async function dbDriver(): Promise<"postgres" | "pglite"> {
  await getDb();
  return g.__sandoraDb!.driver;
}

/** Tests only. */
export async function closeDbForTests() {
  if (g.__sandoraDb) await g.__sandoraDb.close();
  g.__sandoraDb = undefined;
  initPromise = null;
}
