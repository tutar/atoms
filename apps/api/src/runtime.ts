import type { FastifyInstance } from "fastify";
import { setTimeout as delay } from "node:timers/promises";
import { demos, eq } from "@atoms/database";
export interface Target {
  host: string;
  containerId: string;
  port: number;
  healthPath: string;
}
export async function manager(id: string, action: string, body: object = {}) {
  const res = await fetch(process.env.MANAGER_URL + "/" + id + "/" + action, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("运行环境启动失败，请检查 atoms.json 和启动命令");
  return (await res.json()) as Target;
}
export async function launch(
  app: FastifyInstance,
  id: string,
  fixture?: string,
) {
  async function status(status: string) {
    await app.db
      .update(demos)
      .set({ status, updatedAt: Date.now() })
      .where(eq(demos.id, id));
  }
  await status("starting");
  try {
    const target = await manager(id, "start", { fixture });
    const { host, port, healthPath, containerId } = target;
    for (let attempt = 0; attempt < 30; attempt++) {
      const res = await fetch("http://" + host + ":" + port + healthPath, {
        signal: AbortSignal.timeout(600),
        redirect: "manual",
      }).catch(() => null);
      await res?.body?.cancel();
      if (res?.ok) {
        app.sqlite
          .prepare(
            "INSERT OR REPLACE INTO sandboxes(demo_id,container_id,host,port,last_access) VALUES(?,?,?,?,?)",
          )
          .run(id, containerId, host, port, Date.now());
        await status("ready");
        return target;
      }
      await delay(200);
    }
    throw Error("应用未通过 HTTP 就绪检查");
  } catch (error) {
    await status("failed");
    throw error;
  }
}
export function runtimeRoutes(app: FastifyInstance) {
  if (process.env.ATOMS_FIXTURES === "1")
    app.post<{ Body: { fixture: string } }>(
      "/api/demos/:id/fixture",
      { preHandler: app.requireDemo },
      async (req, reply) => {
        try {
          await launch(app, req.demo.id, req.body.fixture);
          return { status: "ready" };
        } catch {
          return reply.code(502).send({ message: "示例启动失败" });
        }
      },
    );
  app.route<{ Params: { id: string; "*": string } }>({
    method: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    url: "/runtime/:id/*",
    handler: async (req, reply) => {
      const target = app.sqlite
        .prepare(
          "SELECT host,port FROM sandboxes JOIN demos ON demos.id=demo_id WHERE demo_id=? AND status='ready'",
        )
        .get(req.params.id);
      if (!target) return reply.code(404).send();
      if (!/^[a-zA-Z0-9.-]+(:[0-9]+)?$/.test(req.host))
        return reply.code(400).send();
      // A host source without a scheme inherits the browser's scheme, including TLS tunnels.
      const prefix = req.host + "/runtime/" + req.params.id + "/";
      const url =
        "http://" +
        target.host +
        ":" +
        target.port +
        "/" +
        req.params["*"].split("/").map(encodeURIComponent).join("/") +
        new URL(req.url, "http://localhost").search;
      reply
        .header("Access-Control-Allow-Origin", "*")
        .header("Access-Control-Allow-Headers", "Content-Type")
        .header(
          "Access-Control-Allow-Methods",
          "GET,POST,PUT,PATCH,DELETE,OPTIONS",
        );
      if (req.method === "OPTIONS") return reply.code(204).send();
      const res = await fetch(url, {
        method: req.method,
        headers: req.headers["content-type"]
          ? { "content-type": req.headers["content-type"] }
          : {},
        body:
          typeof req.body === "string" ? req.body : JSON.stringify(req.body),
        signal: AbortSignal.timeout(10000),
        redirect: "manual",
      }).catch(() => null);
      if (!res) return reply.code(502).send();
      return reply
        .header(
          "Content-Security-Policy",
          [
            "sandbox allow-scripts allow-forms",
            "frame-ancestors 'self'",
            "frame-src 'none'",
            "object-src 'none'",
            "worker-src 'none'",
            "base-uri " + prefix,
            "form-action " + prefix,
            "default-src " + prefix,
            "script-src 'unsafe-inline' " + prefix,
            "style-src 'unsafe-inline' " + prefix,
            "img-src data: blob: " + prefix,
          ].join("; "),
        )
        .header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer")
        .header("Cache-Control", "no-store")
        .type(res.headers.get("content-type") ?? "application/octet-stream")
        .code(res.status)
        .send(Buffer.from(await res.arrayBuffer()));
    },
  });
}
