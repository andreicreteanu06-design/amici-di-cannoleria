import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";

/**
 * Starts a throwaway PostgreSQL 17 server, then builds a template database:
 * Supabase stub + every migration in supabase/migrations, in filename order.
 * Each test clones the template, so tests never share state.
 */

const PORT = 54330;
const ROOT = process.cwd();
const DATA_DIR = join(ROOT, ".pgdata-test");
const MIGRATIONS_DIR = join(ROOT, "supabase", "migrations");

export const TEMPLATE_DB = "amici_template";

export default async function setup(project: TestProject) {
  rmSync(DATA_DIR, { recursive: true, force: true });
  const pg = new EmbeddedPostgres({
    databaseDir: DATA_DIR,
    user: "postgres",
    password: "postgres",
    port: PORT,
    persistent: false,
    onLog: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase(TEMPLATE_DB);

  const client = pg.getPgClient(TEMPLATE_DB);
  await client.connect();
  try {
    await client.query(readFileSync(join(ROOT, "tests", "db", "supabase-stub.sql"), "utf8"));
    const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      try {
        await client.query(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }

  project.provide("pgPort", PORT);

  return async () => {
    await pg.stop();
    rmSync(DATA_DIR, { recursive: true, force: true });
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    pgPort: number;
  }
}
