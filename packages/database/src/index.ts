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
 CREATE TABLE IF NOT EXISTS generation_tasks(
 id TEXT PRIMARY KEY, demo_id TEXT NOT NULL REFERENCES demos(id) ON DELETE CASCADE,
 prompt TEXT NOT NULL,request_id TEXT,status TEXT NOT NULL,question TEXT,
 created_at INTEGER NOT NULL,finished_at INTEGER,UNIQUE(demo_id,request_id));
 CREATE UNIQUE INDEX IF NOT EXISTS active_task ON generation_tasks(demo_id) WHERE finished_at IS NULL;
 CREATE TABLE IF NOT EXISTS agent_sessions(
 demo_id TEXT PRIMARY KEY REFERENCES demos(id) ON DELETE CASCADE,
 session_id TEXT,token TEXT UNIQUE NOT NULL,password TEXT NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS session_events(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,demo_id TEXT NOT NULL REFERENCES demos(id) ON DELETE CASCADE,
 task_id TEXT NOT NULL REFERENCES generation_tasks(id) ON DELETE CASCADE,
 type TEXT NOT NULL,content TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS replay ON session_events(demo_id,seq);
 CREATE TABLE IF NOT EXISTS model_usage(
 demo_id TEXT NOT NULL REFERENCES demos(id) ON DELETE CASCADE,
 task_id TEXT REFERENCES generation_tasks(id) ON DELETE CASCADE,purpose TEXT NOT NULL,
 input_tokens INTEGER NOT NULL,output_tokens INTEGER NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS by_task ON model_usage(task_id);
 CREATE INDEX IF NOT EXISTS by_purpose ON model_usage(demo_id,purpose);
 CREATE TABLE IF NOT EXISTS runtime_grants(
 demo_id TEXT PRIMARY KEY REFERENCES demos(id) ON DELETE CASCADE,token TEXT NOT NULL UNIQUE);
 CREATE INDEX IF NOT EXISTS recent ON demos(owner_id, updated_at DESC);
 `);
  if (
    !sqlite
      .prepare("PRAGMA table_info(sandboxes)")
      .all()
      .some((col) => col.name === "health_path")
  )
    sqlite.exec(
      "ALTER TABLE sandboxes ADD COLUMN health_path TEXT NOT NULL DEFAULT '/'",
    );
  const columns = sqlite.prepare("PRAGMA table_info(generation_tasks)").all();
  for (const [name, type] of Object.entries({
    elapsed_ms: "INTEGER NOT NULL DEFAULT 0",
    repairs: "INTEGER NOT NULL DEFAULT 0",
    reason: "TEXT",
  })) {
    if (!columns.some((col) => col.name === name))
      sqlite.exec(`ALTER TABLE generation_tasks ADD COLUMN ${name} ${type}`);
  }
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
