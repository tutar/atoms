import { isTerminal, type TaskStatus } from "@atoms/shared";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";

import { develop, type Controls } from "./agent.ts";
import { launch } from "./runtime.ts";

function safe(data: object) {
  return JSON.stringify(data, (_, v) =>
    typeof v === "string"
      ? v
          .replace(
            /[0-9a-f]{64}|Bearer [^\s]+|sk-[A-Za-z0-9_-]{10,}/gi,
            "[已隐藏]",
          )
          .slice(0, 8000)
      : v,
  );
}
async function verify(
  app: FastifyInstance,
  demoId: string,
  signal: AbortSignal,
  deadline: number,
): Promise<string | undefined> {
  try {
    await launch(app, demoId, undefined, signal, deadline);
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 503) throw error;
    return "启动失败，请检查 atoms.json、构建命令、服务监听地址、端口和就绪路径。";
  }
  signal.throwIfAborted();
  const res = await fetch(process.env.VERIFIER_URL + "/" + demoId, {
    method: "POST",
    signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
  });
  if (!res.ok) throw Error();
  switch (await res.text()) {
    case "ok":
      return;
    case "blank":
      return "页面白屏，请检查挂载节点、脚本相对路径和首屏内容。";
    case "exception":
      return "首次渲染异常，请检查脚本报错和未处理的异步错误。";
    case "http":
      return "首页请求失败，请检查根路径响应。";
    default:
      throw Error();
  }
}
export type TaskServices = { develop: typeof develop; verify: typeof verify };
export function taskRoutes(
  app: FastifyInstance,
  services: TaskServices = { develop, verify },
) {
  const { sqlite } = app;
  const route = "/api/demos/:id/tasks";
  const owner = { preHandler: app.requireDemo };
  const list = (demoId: string) =>
    sqlite
      .prepare(
        `SELECT id,demo_id demoId,prompt,status,question,repairs,reason,elapsed_ms elapsedMs,created_at createdAt,
 (SELECT count(*) FROM model_usage WHERE task_id=id) calls,
 (SELECT coalesce(sum(input_tokens),0) FROM model_usage WHERE task_id=id) inputTokens,
 (SELECT coalesce(sum(output_tokens),0) FROM model_usage WHERE task_id=id) outputTokens
 FROM generation_tasks WHERE demo_id=? ORDER BY rowid`,
      )
      .all(demoId)
      .map((row) => ({
        ...row,
        id: row.id,
        question: row.question ? JSON.parse(String(row.question)) : undefined,
      }));
  app.get(route, owner, async (req) => list(req.demo.id));
  app.post<{
    Body: { prompt: string; requestId?: string; screenshot?: string };
  }>(route, owner, async (req, reply) => {
    const demoId = req.demo.id;
    const { prompt, requestId, screenshot } = req.body ?? {};
    if (
      screenshot !== undefined &&
      (typeof screenshot !== "string" ||
        screenshot.length > 900000 ||
        !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+={0,2}$/.test(
          screenshot,
        ))
    )
      return reply.code(400).send({ message: "截图无效或过大，请重新框选" });
    if (
      typeof prompt !== "string" ||
      !prompt.trim() ||
      prompt.length > 8000 ||
      (requestId !== undefined &&
        (typeof requestId !== "string" || !requestId || requestId.length > 128))
    )
      return reply.code(400).send({ message: "请检查提交的需求" });
    if (requestId) {
      const previous = sqlite
        .prepare(
          "SELECT id FROM generation_tasks WHERE demo_id=? AND request_id=?",
        )
        .get(demoId, requestId);
      if (previous) return list(demoId).find((x) => x.id === previous.id);
    }
    if (app.runtimeChanges.has(demoId))
      return reply.code(409).send({ message: "请等待运行操作完成" });
    const id = randomUUID();
    const result = sqlite
      .prepare(
        "INSERT OR IGNORE INTO generation_tasks(id,demo_id,prompt,request_id,status,created_at) VALUES(?,?,?,?,'queued',?)",
      )
      .run(id, demoId, prompt, requestId ?? null, Date.now());
    if (!result.changes)
      return reply.code(409).send({ message: "已有任务正在进行" });
    void run(id, demoId, prompt, screenshot);
    return reply.code(202).send(list(demoId).at(-1));
  });

  // Keep the unique active slot until the previous process is confirmed gone.
  async function drain(demoId: string, complete: () => void) {
    if (closed) return;
    if (process.env.MANAGER_URL) {
      try {
        await app.stopRuntime(demoId);
      } catch {
        app.log.warn("等待运行环境停止，将重试");
        if (!closed)
          setTimeout(() => void drain(demoId, complete), 3000).unref();
        return;
      }
    }
    if (!closed) complete();
  }
  let closed = false;
  app.addHook("onClose", async () => {
    closed = true;
  });
  app.addHook("onReady", async () => {
    const rows = sqlite
      .prepare(
        "SELECT demo_id,id FROM generation_tasks WHERE finished_at IS NULL",
      )
      .all();
    await Promise.all(
      rows.map(({ demo_id, id }) =>
        drain(String(demo_id), () => {
          sqlite.exec("BEGIN");
          sqlite
            .prepare(
              "INSERT INTO session_events(demo_id,task_id,type,content,created_at) VALUES(?,?,'done',?,?)",
            )
            .run(
              demo_id,
              id,
              JSON.stringify({ status: "interrupted" }),
              Date.now(),
            );
          sqlite
            .prepare(
              "UPDATE generation_tasks SET status='interrupted',reason='服务重启',question=NULL,finished_at=? WHERE id=?",
            )
            .run(Date.now(), id);
          sqlite.exec("COMMIT");
        }),
      ),
    );
  });
  const active = new Map<
    string,
    {
      answer?: (answers: string[][]) => Promise<void>;
      cancel: (reason?: string) => Promise<void>;
    }
  >();
  app.decorate("exhaustTask", (id: string) => {
    void active.get(id)?.cancel("生成任务的 Token 预算已耗尽。");
  });
  app.post<{ Params: { id: string }; Body: { answers: string[][] } }>(
    "/api/tasks/:id/answer",
    async (req, reply) => {
      const task = owned(req.params.id, req.ownerId);
      if (!task) return reply.code(404).send();
      if (!task.answer) return reply.code(409).send();
      const answers = req.body?.answers;
      const row = sqlite
        .prepare("SELECT question FROM generation_tasks WHERE id=?")
        .get(req.params.id)!;
      if (
        !Array.isArray(answers) ||
        answers.length !== JSON.parse(String(row.question)).questions.length ||
        answers.some(
          (group) =>
            !Array.isArray(group) ||
            !group.length ||
            group.some(
              (x) => typeof x !== "string" || !x.trim() || x.length > 2000,
            ),
        )
      )
        return reply.code(400).send();
      try {
        await task.answer(answers);
      } catch {
        return reply.code(502).send({ message: "回答提交失败，请重试" });
      }
      return { ok: true };
    },
  );
  app.post<{ Params: { id: string } }>(
    "/api/tasks/:id/cancel",
    async (req, reply) => {
      const task = owned(req.params.id, req.ownerId);
      if (!task) return reply.code(404).send();
      await task.cancel();
      if (active.has(req.params.id))
        return reply.code(503).send({ message: "正在重试停止运行环境" });
      return { ok: true };
    },
  );
  function owned(id: string, ownerId: string) {
    return (
      sqlite
        .prepare(
          "SELECT 1 FROM generation_tasks t JOIN demos d ON t.demo_id=d.id WHERE t.id=? AND owner_id=?",
        )
        .get(id, ownerId) && active.get(id)
    );
  }
  async function run(
    id: string,
    demoId: string,
    prompt: string,
    screenshot?: string,
  ) {
    let repairs = 0;
    let elapsed = 0;
    let started: number | undefined;
    let timer: NodeJS.Timeout | undefined;
    function timeout() {
      const reason = "生成时间达到 10 分钟，已停止。";
      void terminate("timed_out", reason);
    }
    const controller = new AbortController();
    const { signal } = controller;
    function emit(type: string, data: object) {
      if (signal.aborted && type !== "done") return;
      sqlite
        .prepare(
          "INSERT INTO session_events(demo_id,task_id,type,content,created_at) VALUES(?,?,?,?,?)",
        )
        .run(demoId, id, type, safe(data), Date.now());
    }
    function phase(
      status: TaskStatus,
      question?: object,

      reason?: string,
    ) {
      const done = isTerminal(status);
      clearTimeout(timer);
      const now = Date.now();
      if (started !== undefined) elapsed += Math.max(0, now - started);
      started = undefined;
      if (!done && !question) {
        started = now;
        timer = setTimeout(timeout, 600000 - elapsed).unref();
      }
      sqlite
        .prepare(
          "UPDATE generation_tasks SET status=?,question=?,finished_at=?,repairs=?,reason=?,elapsed_ms=? WHERE id=?",
        )
        .run(
          status,
          question ? safe(question) : null,
          done ? Date.now() : null,
          repairs,
          reason ?? null,
          elapsed,
          id,
        );
      sqlite
        .prepare("UPDATE demos SET updated_at=? WHERE id=?")
        .run(Date.now(), demoId);
      emit(done ? "done" : "phase", { status });
      if (done) {
        active.delete(id);
        controller.abort();
      }
    }
    let stopping: Promise<void> | undefined;
    function terminate(
      status: "cancelled" | "failed" | "timed_out",
      reason: string,
    ) {
      return (stopping ??= cleanup(status, reason));
    }
    async function cleanup(status: TaskStatus, reason: string) {
      delete task.answer;
      clearTimeout(timer);
      if (status !== "cancelled") emit("error", { text: reason });
      controller.abort();
      if (started !== undefined) elapsed += Math.max(0, Date.now() - started);
      started = undefined;
      await controls.stop?.().catch(() => {});
      await drain(demoId, () => phase(status, undefined, reason));
    }
    const task: {
      answer?: (answers: string[][]) => Promise<void>;
      cancel: (reason?: string) => Promise<void>;
    } = {
      cancel: (reason) =>
        terminate(reason ? "failed" : "cancelled", reason ?? "创建者已取消"),
    };
    active.set(id, task);
    const controls: Controls = {
      signal,
      emit,
      question: ({ id, questions }, answer) => {
        if (signal.aborted) return;
        const question = { id, questions };
        phase("waiting_input", question);
        emit("question", question);
        task.answer = async function submit(answers) {
          delete task.answer;
          try {
            await answer(answers);
          } catch (error) {
            if (!signal.aborted && !task.answer) task.answer = submit;
            throw error;
          }
          if (signal.aborted || task.answer) return;
          phase(repairs ? "repairing" : "running");
          emit("message", { role: "user", text: answers.flat().join("、") });
        };
      },
    };
    emit("message", { role: "user", text: prompt });
    phase("running");
    try {
      for (;;) {
        await services.develop(
          app,
          demoId,
          prompt,
          controls,
          repairs ? undefined : screenshot,
        );
        signal.throwIfAborted();
        phase("verifying");
        const issue = await services.verify(
          app,
          demoId,
          signal,
          started! + 600000 - elapsed,
        );
        signal.throwIfAborted();
        if (!issue) return phase("succeeded");
        emit("error", { text: issue });
        if (repairs === 2) return phase("failed", undefined, issue);
        repairs++;
        phase("repairing");
        prompt = "请在当前工作空间修复以下验证问题，保留已有业务数据。" + issue;
      }
    } catch (error) {
      const text =
        (error as { statusCode?: number })?.statusCode === 503
          ? "运行容量已满，请先停止其他作品"
          : "生成或验证服务异常，请检查模型配置和运行环境。";
      if (!signal.aborted) await terminate("failed", text);
    }
  }
}
