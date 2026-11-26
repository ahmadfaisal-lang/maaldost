import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

type Db = ReturnType<typeof drizzle<typeof schema>>;

const globalForDb = globalThis as unknown as { __maaldostSql?: postgres.Sql; __maaldostDb?: Db };

function connectionString() {
  return process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/maaldost";
}

/** Lazily created, reused across hot reloads. */
export function getSql(): postgres.Sql {
  if (!globalForDb.__maaldostSql) {
    globalForDb.__maaldostSql = postgres(connectionString(), {
      max: Number(process.env.DB_POOL_MAX ?? 10),
      idle_timeout: 30,
      connect_timeout: 10,
      onnotice: () => {},
    });
  }
  return globalForDb.__maaldostSql;
}

export function getDb(): Db {
  if (!globalForDb.__maaldostDb) {
    globalForDb.__maaldostDb = drizzle(getSql(), { schema });
  }
  return globalForDb.__maaldostDb;
}

export const db = new Proxy({} as Db, {
  get(_t, prop) {
    const real = getDb() as unknown as Record<string | symbol, unknown>;
    const value = real[prop];
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(real) : value;
  },
});

export { schema };
