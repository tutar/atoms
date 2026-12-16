import type { FastifyInstance } from "fastify";

export function inspectionRoutes(
  app: FastifyInstance,
  wake: (id: string) => Promise<void>,
) {
  const owner = { preHandler: app.requireDemo };
  const replay = app.sqlite.prepare(
    "SELECT seq,task_id taskId,type,content,created_at createdAt FROM session_events WHERE demo_id=? AND seq>? ORDER BY seq LIMIT 64",
  );
  app.get("/api/demos/:id/events", owner, async (req, reply) => {
    let cursor = Number(req.headers["last-event-id"] ?? 0);
    if (!Number.isSafeInteger(cursor) || cursor < 0)
      return reply.code(400).send();
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    });
    stream.flushHeaders();
    let last = Date.now();
    function pump() {
      if (stream.destroyed || stream.writableNeedDrain) return;
      for (const row of replay.all(req.demo.id, cursor)) {
        cursor = Number(row.seq);
        last = Date.now();
        const event = { ...row, content: JSON.parse(String(row.content)) };
        if (
          !stream.write(
            "id: " + cursor + "\ndata: " + JSON.stringify(event) + "\n\n",
          )
        )
          break;
      }
      if (Date.now() - last >= 15000) {
        stream.write(": heartbeat\n\n");
        last = Date.now();
      }
    }
    const timer = setInterval(pump, 250);
    stream.once("close", () => clearInterval(timer));
    pump();
  });

  app.get<{ Querystring: { path?: string } }>(
    "/api/demos/:id/files",
    owner,
    async (req, reply) => {
      const { path } = req.query;
      if (
        path !== undefined &&
        (typeof path !== "string" ||
          path.length > 4096 ||
          path.split("/").some((part) => !part || part.startsWith(".")))
      )
        return reply.code(400).send();
      try {
        await wake(req.demo.id);
        const res = await fetch(
          process.env.MANAGER_URL + "/" + req.demo.id + "/files",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ path }),
          },
        );
        if (res.ok) return await res.json();
      } catch {}
      return reply.code(503).send({
        message: path
          ? "无法读取，请选择 256 KB 以内的文本文件"
          : "暂无可用源码，请确认运行环境已启动",
      });
    },
  );
}
