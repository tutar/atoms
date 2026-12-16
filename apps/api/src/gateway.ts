import Fastify, { type FastifyInstance } from "fastify";
import { Readable } from "node:stream";

export function gateway({ sqlite, exhaustTask }: FastifyInstance) {
  const budget = Number(process.env.TASK_TOKEN_BUDGET ?? 0);
  if (!Number.isSafeInteger(budget) || budget < 0)
    throw Error("Invalid TASK_TOKEN_BUDGET");
  const service = Fastify({ bodyLimit: 16 * 1024 * 1024 });
  service.post<{ Body: Record<string, unknown> }>(
    "/v1/chat/completions",
    async (req, reply) => {
      const { MODEL_BASE_URL, MODEL_API_KEY, MODEL_ID } = process.env;
      if (!MODEL_BASE_URL || !MODEL_API_KEY || !MODEL_ID)
        return reply.code(503).send();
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
      const response = await fetch(
        MODEL_BASE_URL.replace(/\/$/, "") + "/chat/completions",
        {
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
        },
      ).catch(() => null);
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
            if (Number.isSafeInteger(usage?.prompt_tokens))
              input = usage.prompt_tokens;
            if (Number.isSafeInteger(usage?.completion_tokens))
              output = usage.completion_tokens;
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
