import { instrument } from "./preview.ts";
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { setTimeout as delay } from "node:timers/promises";

export interface Target {
  host: string;
  containerId: string;
  port: number;
  healthPath: string;
  running?: boolean;
}
export async function manager(
  id: string,
  action: string,
  body: object = {},
  signal?: AbortSignal,
) {
  const res = await fetch(process.env.MANAGER_URL + "/" + id + "/" + action, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (res.status === 503)
    throw Object.assign(Error("运行容量已满，请先停止其他作品"), {
      statusCode: 503,
    });
  if (!res.ok) throw Error("运行环境启动失败，请检查 atoms.json 和启动命令");
  return (await res.json()) as Target;
}
export function recordContainer(
  { sqlite }: FastifyInstance,
  id: string,
  target: Target,
) {
  sqlite
    .prepare(
      `INSERT INTO sandboxes(demo_id,container_id,host,port,last_access) VALUES(?,?,?,0,?)
 ON CONFLICT(demo_id) DO UPDATE SET container_id=excluded.container_id, host=excluded.host,last_access=excluded.last_access`,
    )
    .run(id, target.containerId, target.host, Date.now());
}
async function healthy(
  host: string,
  port: number,
  path: string,
  signal?: AbortSignal,
) {
  const res = await fetch("http://" + host + ":" + port + path, {
    signal: AbortSignal.any([
      ...(signal ? [signal] : []),
      AbortSignal.timeout(600),
    ]),
    redirect: "manual",
  }).catch(() => null);
  await res?.body?.cancel();
  signal?.throwIfAborted();
  return res?.ok;
}
export async function launch(
  app: FastifyInstance,
  id: string,
  fixture?: string,
  signal?: AbortSignal,
  deadline = Date.now() + 600000,
) {
  function status(status: string) {
    signal?.throwIfAborted();
    app.sqlite
      .prepare("UPDATE demos SET status=?,updated_at=? WHERE id=?")
      .run(status, Date.now(), id);
  }
  status("starting");
  let container: Target | undefined;
  try {
    container = await manager(id, "ensure", {}, signal);
    signal?.throwIfAborted();
    recordContainer(app, id, container);
    const runtimeToken = randomBytes(32).toString("hex");
    app.sqlite
      .prepare("INSERT OR REPLACE INTO runtime_grants VALUES(?,?)")
      .run(id, runtimeToken);
    const target = await manager(
      id,
      "start",
      { fixture, runtimeToken, deadline },
      signal,
    );

    const { host, port, healthPath, containerId } = target;
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await healthy(host, port, healthPath, signal)) {
        signal?.throwIfAborted();
        app.sqlite
          .prepare(
            "INSERT OR REPLACE INTO sandboxes(demo_id,container_id,host,port,last_access,health_path) VALUES(?,?,?,?,?,?)",
          )
          .run(id, containerId, host, port, Date.now(), healthPath);
        status("ready");
        return target;
      }
      await delay(200, undefined, { signal });
    }
    throw Error("应用未通过 HTTP 就绪检查");
  } catch (error) {
    status(
      !container || (error as { statusCode?: number }).statusCode === 503
        ? "stopped"
        : "failed",
    );
    throw error;
  }
}
declare module "fastify" {
  interface FastifyInstance {
    stopRuntime: (id: string) => Promise<void>;
    runtimeChanges: Map<string, Promise<void>>;
  }
}

function lifecycle(app: FastifyInstance) {
  const { sqlite } = app;
  const pending = new Map<string, Promise<void>>();
  app.decorate("runtimeChanges", pending);
  const active = (id: string) =>
    sqlite
      .prepare(
        "SELECT 1 FROM generation_tasks WHERE demo_id=? AND finished_at IS NULL",
      )
      .get(id);
  const touch = (id: string) =>
    sqlite
      .prepare("UPDATE sandboxes SET last_access=? WHERE demo_id=?")
      .run(Date.now(), id);
  const status = (id: string) =>
    sqlite.prepare("SELECT status FROM demos WHERE id=?").get(id)?.status;
  const stopped = (id: string) => {
    sqlite
      .prepare(
        "UPDATE demos SET status='stopped' WHERE id=? AND status IN ('starting','ready')",
      )
      .run(id);
    sqlite.prepare("DELETE FROM runtime_grants WHERE demo_id=?").run(id);
    sqlite
      .prepare("UPDATE sandboxes SET last_access=0 WHERE demo_id=?")
      .run(id);
  };
  function change(id: string, work: () => Promise<void>) {
    const promise = work().finally(() => pending.delete(id));
    pending.set(id, promise);
    return promise;
  }
  async function stop(id: string) {
    await manager(id, "stop", {}, AbortSignal.timeout(15000));
    stopped(id);
  }
  app.decorate("stopRuntime", stop);
  async function wake(id: string) {
    await pending.get(id);
    if (status(id) === "stopped" && !active(id)) {
      await (pending.get(id) ??
        change(id, () => launch(app, id).then(() => {})));
    }
    touch(id);
  }
  const owner = { preHandler: app.requireDemo };
  const path = "/api/demos/:id";
  app.get(path + "/usage", owner, async (req) => {
    const totals =
      sqlite.prepare(`SELECT count(*) calls, coalesce(sum(input_tokens),0) inputTokens,
      coalesce(sum(output_tokens),0) outputTokens FROM model_usage WHERE demo_id=? AND purpose=?`);
    return {
      runtime: totals.get(req.demo.id, "runtime"),
      development: totals.get(req.demo.id, "development"),
    };
  });
  app.post(path + "/wake", owner, async (req) => {
    await wake(req.demo.id);
    return { ...req.demo, status: status(req.demo.id) };
  });
  for (const action of ["stop", "restart", "delete"]) {
    app.route<{ Body: { confirm?: string } }>({
      method: action === "delete" ? "DELETE" : "POST",
      url: action === "delete" ? path : path + "/" + action,
      ...owner,
      handler: async (req, reply) => {
        const { id } = req.demo;
        if (action === "delete" && req.body?.confirm !== id)
          return reply.code(400).send({ message: "请确认删除作品" });
        if (active(id) || pending.has(id))
          return reply
            .code(409)
            .send({ message: "生成任务或运行操作尚未结束" });
        await change(id, async () => {
          if (action === "stop") return stop(id);
          if (action === "delete") {
            await manager(id, "delete");
            sqlite.prepare("DELETE FROM demos WHERE id=?").run(id);
          } else {
            await manager(id, "rebuild");
            stopped(id);
            await launch(app, id);
          }
        });
        return reply.code(204).send();
      },
    });
  }
  if (process.env.MANAGER_URL) {
    app.addHook("onReady", async () => {
      for (const row of sqlite
        .prepare(
          "SELECT id,status,container_id,host,port,health_path FROM demos LEFT JOIN sandboxes ON demo_id=id WHERE status IN ('ready','starting') OR last_access>0",
        )
        .all()) {
        const id = String(row.id);
        if (active(id)) continue; // interrupted tasks own their cleanup
        if (row.status === "starting") {
          await stop(id).catch(() => stopped(id));
          continue;
        }
        const state = await manager(
          id,
          "inspect",
          {},
          AbortSignal.timeout(5000),
        ).catch(() => null);
        if (
          !state?.running ||
          state.containerId !== row.container_id ||
          (row.status === "ready" &&
            (!row.port ||
              !(await healthy(
                String(row.host),
                Number(row.port),
                String(row.health_path),
              ))))
        )
          stopped(id);
      }
    });
    const timer = setInterval(() => {
      for (const row of sqlite
        .prepare(
          "SELECT demo_id FROM sandboxes WHERE last_access>0 AND last_access<=?",
        )
        .all(Date.now() - 30 * 60_000)) {
        const id = String(row.demo_id);
        if (!pending.has(id) && !active(id))
          void change(id, () => stop(id)).catch(() =>
            app.log.warn("停止空闲作品失败"),
          );
      }
    }, 60_000);
    app.addHook("onClose", async () => clearInterval(timer));
  }
  return wake;
}

export function runtimeRoutes(app: FastifyInstance) {
  const wake = lifecycle(app);
  if (process.env.ATOMS_FIXTURES === "1")
    app.post<{ Body: { fixture: string } }>(
      "/api/demos/:id/fixture",
      { preHandler: app.requireDemo },
      async (req, reply) => {
        try {
          await launch(app, req.demo.id, req.body.fixture);
          return { status: "ready" };
        } catch (error) {
          if ((error as { statusCode?: number }).statusCode === 503)
            throw error;
          return reply.code(502).send({ message: "示例启动失败" });
        }
      },
    );
  app.route<{ Params: { id: string; "*": string } }>({
    method: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    url: "/runtime/:id/*",
    handler: async (req, reply) => {
      await wake(req.params.id);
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
      const body = Buffer.from(await res.arrayBuffer());
      const preview =
        req.headers["sec-fetch-dest"] === "iframe" &&
        /^text\/html\b/i.test(res.headers.get("content-type") ?? "");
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
        .send(preview ? instrument(body) : body);
    },
  });
  return wake;
}
