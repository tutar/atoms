import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";

export { and, eq, desc } from "drizzle-orm";
export const users = sqliteTable("users", {
  id: text().primaryKey(),
  digest: text().notNull().unique(),
  createdAt: integer("created_at").notNull(),
});
export const demos = sqliteTable("demos", {
  id: text().primaryKey(),
  ownerId: text("owner_id")
    .notNull()
    .references(() => users.id),
  name: text().notNull(),
  prompt: text().notNull(),
  updatedAt: integer("updated_at").notNull(),
  status: text().notNull(),
});

export function openDatabase(path: string) {
  const sqlite = new DatabaseSync(path);
  sqlite.exec(`
 PRAGMA journal_mode=WAL;
 PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS users(
 id TEXT PRIMARY KEY,digest TEXT NOT NULL UNIQUE,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS demos(
 id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES users(id),
 name TEXT NOT NULL,prompt TEXT NOT NULL,updated_at INTEGER NOT NULL,status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sandboxes(
 demo_id TEXT PRIMARY KEY REFERENCES demos(id) ON DELETE CASCADE, container_id TEXT NOT NULL,
 host TEXT NOT NULL,port INTEGER NOT NULL,last_access INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS recent ON demos(owner_id, updated_at DESC);
 `);
  // Drizzle maps positional values from the native Node SQLite driver.
  const db = drizzle(async (sql, params, method) => {
    const stmt = sqlite.prepare(sql);
    if (method === "run") return { rows: [], ...stmt.run(...params) };
    stmt.setReturnArrays(true);
    const rows = stmt.all(...params);
    return { rows: method === "get" ? rows[0] : rows } as { rows: unknown[] };
  });
  return { db, sqlite };
}
