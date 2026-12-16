import Fastify, { type FastifyInstance } from "fastify";
import { Readable } from "node:stream";

export function completionURL(base: string) {
  const url = new URL(base);
  url.pathname =
    (url.pathname.replace(/\/+$/, "") || "/v1") + "/chat/completions";
  return url.href;
}

function modelConfig() {
  const { MODEL_BASE_URL, MODEL_API_KEY, MODEL_ID } = process.env;
  return MODEL_BASE_URL && MODEL_API_KEY && MODEL_ID
    ? { MODEL_BASE_URL, MODEL_API_KEY, MODEL_ID }
    : undefined;
}
function tokens(n: unknown, previous = 0) {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0
    ? n
    : previous;
}
export function gateway({ sqlite, exhaustTask }: FastifyInstance) {
  const budget = Number(process.env.TASK_TOKEN_BUDGET ?? 0);
  if (!Number.isSafeInteger(budget) || budget < 0)
    throw Error("Invalid TASK_TOKEN_BUDGET");
  const service = Fastify({ bodyLimit: 16 * 1024 * 1024 });
  const limit = Number(process.env.RUNTIME_CALL_BUDGET ?? 100);
  if (!Number.isSafeInteger(limit) || limit < 0)
    throw Error("Invalid RUNTIME_CALL_BUDGET");
  service.post<{ Body: { prompt: string } }>(
    "/runtime",
    { bodyLimit: 32768 },
    async (req, reply) => {
      const config = modelConfig();
      if (!config) return reply.code(503).send();
      const { MODEL_BASE_URL, MODEL_API_KEY, MODEL_ID } = config;
      const grant = sqlite
        .prepare(
          "SELECT demo_id FROM runtime_grants JOIN demos ON id=demo_id WHERE token=? AND status='ready'",
        )
        .get(
          req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1] ??
            "",
        );
      if (!grant) return reply.code(403).send();
      const prompt = req.body?.prompt;
      if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 4096)
        return reply.code(400).send();
      // Reserve before contacting upstream so parallel requests share the same ceiling.
      const reservation = sqlite
        .prepare(
          "INSERT INTO model_usage SELECT ?,NULL,'runtime',0,0,? WHERE (SELECT count(*) FROM model_usage WHERE demo_id=? AND purpose='runtime')<?",
        )
        .run(grant.demo_id, Date.now(), grant.demo_id, limit);
      if (!reservation.changes)
        return reply.code(429).send({ message: "模型额度已耗尽" });
      const result = await fetch(completionURL(MODEL_BASE_URL), {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8500),
        headers: {
          authorization: "Bearer " + MODEL_API_KEY,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: MODEL_ID,
          messages: [{ role: "user", content: prompt }],
          max_tokens: 512,
        }),
      })
        .then(async (r) => (r.ok ? r.json() : r.body?.cancel()))
        .catch(() => null);
      const text = result?.choices?.[0]?.message?.content;
      sqlite
        .prepare(
          "UPDATE model_usage SET input_tokens=?,output_tokens=? WHERE rowid=? AND demo_id=? AND purpose='runtime'",
        )
        .run(
          tokens(result?.usage?.prompt_tokens),
          tokens(result?.usage?.completion_tokens),
          reservation.lastInsertRowid,
          grant.demo_id,
        );
      if (typeof text !== "string" || text.includes(MODEL_API_KEY))
        return reply.code(502).send({ message: "模型请求失败" });
      return { text };
    },
  );
  service.post<{ Body: Record<string, unknown> }>(
    "/v1/chat/completions",
    async (req, reply) => {
      const config = modelConfig();
      if (!config) return reply.code(503).send();
      const { MODEL_BASE_URL, MODEL_API_KEY, MODEL_ID } = config;
      const grant = sqlite
        .prepare(
          `SELECT generation_tasks.id task,demo_id demo FROM agent_sessions JOIN generation_tasks USING(demo_id)
 WHERE 'Bearer '||token=? AND finished_at IS NULL AND status IN ('running','repairing')`,
        )
        .get(req.headers.authorization ?? "");
      if (!grant) return reply.code(403).send();
      const stream = req.body.stream === true;
      const controller = new AbortController();
      reply.raw.once("close", () => controller.abort());
      const response = await fetch(completionURL(MODEL_BASE_URL), {
        method: "POST",
        redirect: "error",
        signal: controller.signal,
        headers: {
          authorization: "Bearer " + MODEL_API_KEY,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          ...req.body,
          model: MODEL_ID,
          ...(stream && { stream_options: { include_usage: true } }),
        }),
      }).catch(() => null);
      if (!response?.ok || !response.body) {
        await response?.body?.cancel();
        return reply.code(400).send({ error: { message: "模型请求失败" } });
      }
      const record = sqlite.prepare(
        "INSERT INTO model_usage VALUES(?,?,'development',?,?,?)",
      );
      async function* meter(body: ReadableStream<Uint8Array>) {
        let input = 0,
          output = 0,
          line = "";
        function inspect(line: string) {
          try {
            const usage = JSON.parse(line.replace(/^data:\s*/, "")).usage;
            input = tokens(usage?.prompt_tokens, input);
            output = tokens(usage?.completion_tokens, output);
          } catch {
            /* SSE metadata and [DONE] */
          }
        }
        try {
          const decoder = new TextDecoder();
          for await (const chunk of body) {
            line += decoder.decode(chunk, { stream: true });
            if (stream) {
              const lines = line.split("\n");
              line = lines.pop()!;
              lines.forEach(inspect);
            }
            yield chunk;
          }
          inspect(line + decoder.decode());
        } finally {
          record.run(grant!.demo, grant!.task, input, output, Date.now());
          if (budget) {
            const used = sqlite
              .prepare(
                "SELECT sum(input_tokens+output_tokens) tokens FROM model_usage WHERE task_id=? AND purpose='development'",
              )
              .get(grant!.task);
            if (Number(used?.tokens) >= budget)
              exhaustTask(String(grant!.task));
          }
        }
      }
      return reply
        .type(stream ? "text/event-stream" : "application/json")
        .send(Readable.from(meter(response.body)));
    },
  );
  return service;
}
