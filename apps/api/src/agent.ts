import {
  createOpencodeClient,
  type QuestionRequest,
} from "@opencode-ai/sdk/v2/client";
import { setTimeout as delay } from "node:timers/promises";
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { manager, recordContainer } from "./runtime.ts";

const system = `你在独立 Demo 中负责实现并迭代可交互网页。仅在需求存在关键歧义时用 question 工具。使用真实工具写入 /workspace/app，自选技术栈和存储。先写 atoms.json 和可启动的最小版本，再分步完善。单次输出上限 8192 tokens，每次工具调用只写一小段，大文件先 write 后分段 edit。如工具参数被截断，缩小写入内容，避免重复发送整文件。当前环境没有公网，已预装 React、React DOM、Express、Vite（无需 install，vite build 时 base 必须是 ./，避免写入父目录），优先使用 Node 24 内置模块或 Python3 标准库，SQLite 按需使用。持久业务数据写入 /workspace/data（仅应用进程可写）。不要读取环境凭据或访问平台。仅用户需要模型功能时，在应用服务端 POST 到 process.env.ATOMS_MODEL_URL，Authorization 为 Bearer 加空格及环境变量 ATOMS_MODEL_TOKEN，JSON 请求 {"prompt":"最多4096字符"}，响应 {"text":"结果"}，429 时展示模型额度已耗尽。不得输出或向浏览器传递环境变量。所有资源与 API 使用 ./ 相对路径，页面在隔离 iframe，不能依赖 cookies、本地存储或外部资源。必须提供 /workspace/app/atoms.json，格式如 {"name":"作品","start":"node server.mjs","port":8080,"healthPath":"/"}，可选 install、build 字符串。服务从 /workspace/app 启动，监听 0.0.0.0 和声明的端口，不能用 4096。测试后关闭测试进程，平台会启动并检查。用中文简短汇报。`;
export type Controls = {
  signal: AbortSignal;
  emit: (type: string, data: object) => void;
  question: (
    q: QuestionRequest,
    reply: (answers: string[][]) => Promise<void>,
  ) => void;
  stop?: () => Promise<void>;
};
const secret = () => randomBytes(32).toString("hex");
export async function develop(
  app: FastifyInstance,
  demoId: string,
  text: string,
  control: Controls,
  screenshot?: string,
) {
  if (!process.env.MANAGER_URL) throw Error();
  const { sqlite } = app;
  const { signal, emit } = control;
  sqlite
    .prepare(
      "INSERT OR IGNORE INTO agent_sessions(demo_id,token,password,updated_at) VALUES(?,?,?,?)",
    )
    .run(demoId, secret(), secret(), Date.now());
  const credentials = sqlite
    .prepare(
      "SELECT token,password,session_id FROM agent_sessions WHERE demo_id=?",
    )
    .get(demoId) as {
    token: string;
    password: string;
    session_id: string | null;
  };
  const { token, password } = credentials;
  const target = await manager(demoId, "agent", { token, password });
  signal.throwIfAborted();
  recordContainer(app, demoId, target);
  const { host } = target;
  const client = createOpencodeClient({
    baseUrl: "http://" + host + ":4096",
    directory: "/workspace/app",
    headers: {
      Authorization:
        "Basic " + Buffer.from("opencode:" + password).toString("base64"),
    },
  });
  for (let i = 0; i < 80; i++) {
    signal.throwIfAborted();
    if (
      (
        await client.global
          .health({ signal: AbortSignal.timeout(750) })
          .catch(() => null)
      )?.data?.healthy
    )
      break;
    await delay(250);
  }
  signal.throwIfAborted();
  const opts = { signal, throwOnError: true } as const;
  const sessionID =
    credentials.session_id ??
    (await client.session.create({ title: "Demo" }, opts)).data.id;
  if (credentials.session_id) await client.session.get({ sessionID }, opts);
  signal.throwIfAborted();
  sqlite
    .prepare(
      "UPDATE agent_sessions SET session_id=?,updated_at=? WHERE demo_id=?",
    )
    .run(sessionID, Date.now(), demoId);
  control.stop = async () => {
    await client.session.abort(
      { sessionID },
      { signal: AbortSignal.timeout(5000) },
    );
  };
  const { stream } = await client.event.subscribe(undefined, {
    ...opts,
    sseMaxRetryAttempts: 1,
  });
  await stream.next();
  signal.throwIfAborted();
  await client.session.promptAsync(
    {
      sessionID,
      system,
      model: { providerID: "atoms", modelID: "default" },
      parts: [
        { type: "text", text },
        ...(screenshot
          ? [
              {
                type: "file" as const,
                mime: "image/jpeg",
                filename: "preview.jpg",
                url: screenshot,
              },
            ]
          : []),
      ],
    },
    opts,
  );
  const calls = new Set<string>();
  for await (const event of stream) {
    signal.throwIfAborted();
    const p = event.properties;
    if (!("sessionID" in p) || p.sessionID !== sessionID) continue;
    switch (event.type) {
      case "session.error":
        throw Error("OpenCode error");
      case "session.idle":
        return;
      case "question.asked": {
        const q = event.properties;
        control.question(q, async (answers) => {
          await client.question.reply({ requestID: q.id, answers }, opts);
        });
        break;
      }
      case "message.part.updated": {
        const { part } = event.properties;
        if (part.type === "text" && part.time?.end && !part.synthetic)
          emit("message", { role: "assistant", text: part.text });
        if (part.type !== "tool") break;
        const { tool, callID, state } = part;
        if (state.status === "running" && !calls.has(callID)) {
          calls.add(callID);
          emit("tool_call", {
            tool,
            text: String(
              state.input.command ??
                state.input.filePath ??
                state.title ??
                tool,
            ),
          });
        }
        if (state.status === "completed" || state.status === "error") {
          emit("tool_result", {
            tool,
            text: state.status === "completed" ? state.output : state.error,
          });
          if (
            state.status === "completed" &&
            ["edit", "write", "apply_patch"].includes(tool)
          )
            emit("file_change", { path: state.input.filePath ?? "" });
        }
        break;
      }
    }
  }
  throw Error("OpenCode disconnected");
}
