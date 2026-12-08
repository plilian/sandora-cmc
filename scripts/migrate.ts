/**
 * Applies database migrations (drizzle/). The app also migrates automatically on first request;
 * this script is for deployments that prefer an explicit step.
 *   npm run db:migrate      (reads DATABASE_URL from .env.local or the environment)
 */
import "./load-env";
import path from "node:path";
import fs from "node:fs";

async function main() {
  const folder = path.join(process.cwd(), "drizzle");
  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const { migrate } = await import("drizzle-orm/node-postgres/migrator");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await migrate(drizzle(pool), { migrationsFolder: folder });
    await pool.end();
    console.log("Migrated PostgreSQL database.");
  } else {
    const dir = path.resolve(process.env.PGLITE_DATA_DIR ?? "./.data/pglite");
    fs.mkdirSync(dir, { recursive: true });
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const client = new PGlite(dir);
    await migrate(drizzle(client), { migrationsFolder: folder });
    await client.close();
    console.log(`Migrated embedded database at ${dir}.`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
