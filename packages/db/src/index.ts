import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as relations from "./relations";
import * as schema from "./schema";

const fullSchema = { ...schema, ...relations };
export type Database = PostgresJsDatabase<typeof fullSchema>;
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

// Reuse the pool across hot reloads in development.
const globalForDb = globalThis as unknown as { __llSql?: postgres.Sql; __llDb?: Database; __llQueries?: number };

/** Statements sent so far (only counted when DB_COUNT_QUERIES is set). */
export const queryCount = () => globalForDb.__llQueries ?? 0;

function create(): Database {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  const isProd = process.env.NODE_ENV === "production";
  const sql =
    globalForDb.__llSql ??
    postgres(url, {
      max: isProd ? 20 : 8,
      idle_timeout: 30,
      onnotice: () => {},
      // Diagnostics only (scripts/db-timing.ts): count statements sent.
      ...(process.env.DB_COUNT_QUERIES ? { debug: () => void (globalForDb.__llQueries = (globalForDb.__llQueries ?? 0) + 1) } : {}),
    });
  globalForDb.__llSql = sql;
  return drizzle(sql, { schema: fullSchema });
}

export const db: Database = new Proxy({} as Database, {
  get(_target, prop) {
    globalForDb.__llDb ??= create();
    return Reflect.get(globalForDb.__llDb, prop, globalForDb.__llDb);
  },
});

export async function closeDb() {
  await globalForDb.__llSql?.end({ timeout: 5 });
  globalForDb.__llSql = undefined;
  globalForDb.__llDb = undefined;
}

export { schema, relations };
