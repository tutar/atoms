import { taskRoutes, type TaskServices } from "./tasks.ts";
import { inspectionRoutes } from "./inspection.ts";
import { runtimeRoutes } from "./runtime.ts";
import Fastify, { type FastifyRequest, type FastifyReply } from "fastify";
import cookie from "@fastify/cookie";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { openDatabase, users, demos, and, eq, desc } from "@atoms/database";
import type { Demo } from "@atoms/shared";

type Database = ReturnType<typeof openDatabase>;
declare module "fastify" {
  interface FastifyInstance extends Database {
    exhaustTask: (id: string) => void;
    requireDemo: (
      request: FastifyRequest,
      reply: FastifyReply,
    ) => Promise<void>;
  }
  interface FastifyRequest {
    ownerId: string;
    demo: Demo;
  }
}

const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const fields = {
  id: demos.id,
  prompt: demos.prompt,
  name: demos.name,
  status: demos.status,
  updatedAt: demos.updatedAt,
};
export function buildApp({
  dbPath = process.env.DB_PATH ?? "atoms.sqlite",
  services,
}: { dbPath?: string; services?: TaskServices } = {}) {
  const app = Fastify();
  const { db, sqlite } = openDatabase(dbPath);
  app.decorate("db", db).decorate("sqlite", sqlite);
  app.addHook("onClose", async () => sqlite.close());
  app.register(cookie);
  app.decorateRequest("ownerId", "");
  app.decorateRequest("demo");
  app.addHook("onRequest", async (req, reply) => {
    if (!req.url.startsWith("/api/")) return;
    reply.header("Cache-Control", "no-store");
    const token = req.cookies.atoms;
    const user =
      token &&
      (await db
        .select()
        .from(users)
        .where(eq(users.digest, digest(token)))
        .get());
    if (user) {
      req.ownerId = user.id;
      return;
    }
    const key = randomBytes(32).toString("base64url");
    req.ownerId = randomUUID();
    await db
      .insert(users)
      .values({ id: req.ownerId, digest: digest(key), createdAt: Date.now() });
    reply.setCookie("atoms", key, {
      httpOnly: true,
      sameSite: "strict",
      path: "/api/",
      maxAge: 31536000,
      secure:
        req.headers["x-forwarded-proto"] === "https" ||
        req.protocol === "https",
    });
  });
  app.decorate(
    "requireDemo",
    async (req: FastifyRequest, reply: FastifyReply) => {
      const { id } = req.params as { id: string };
      const demo = await db
        .select(fields)
        .from(demos)
        .where(and(eq(demos.ownerId, req.ownerId), eq(demos.id, id)))
        .get();
      if (!demo) {
        await reply.code(404).send({ message: "作品不存在或无权访问" });
        return;
      }
      req.demo = demo;
    },
  );
  app.get("/api/demos", (req) =>
    db
      .select(fields)
      .from(demos)
      .where(eq(demos.ownerId, req.ownerId))
      .orderBy(desc(demos.updatedAt))
      .all(),
  );
  app.post<{ Body: { prompt: string } }>("/api/demos", async (req, reply) => {
    const prompt =
      typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 8000)
      return reply.code(400).send({ message: "请输入 1 到 8000 个字符的需求" });
    const demo = {
      id: randomUUID(),
      name: Array.from(prompt).slice(0, 18).join(""),
      prompt,
      status: "created",
      updatedAt: Date.now(),
    };
    await db.insert(demos).values({ ...demo, ownerId: req.ownerId });
    return reply.code(201).send(demo);
  });
  app.get(
    "/api/demos/:id",
    { preHandler: app.requireDemo },
    async (req) => req.demo,
  );
  app.patch<{ Body: { name: string } }>(
    "/api/demos/:id",
    { preHandler: app.requireDemo },
    async (req, reply) => {
      const name =
        typeof req.body?.name === "string" ? req.body.name.trim() : "";
      if (!name || name.length > 60)
        return reply.code(400).send({ message: "作品名称需要 1 到 60 个字符" });
      const changes = { name, updatedAt: Date.now() };
      await db
        .update(demos)
        .set(changes)
        .where(and(eq(demos.ownerId, req.ownerId), eq(demos.id, req.demo.id)));
      return { ...req.demo, ...changes };
    },
  );
  const wake = runtimeRoutes(app);
  taskRoutes(app, services);
  inspectionRoutes(app, wake);
  return app;
}
