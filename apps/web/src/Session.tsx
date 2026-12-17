import type { Attachment } from "./Picker";
import { useEffect, useRef, useState } from "react";
import {
  X,
  MousePointer2,
  ArrowUp,
  Sparkles,
  Square,
  LoaderCircle,
} from "lucide-react";
import { type Demo, type TaskStatus, isTerminal } from "@atoms/shared";
import { api } from "./api";

type Question = {
  question: string;
  options: { label: string; description: string }[];
  multiple?: boolean;
  custom?: boolean;
};
type Task = {
  id: string;
  status: TaskStatus;
  prompt: string;
  question?: { id: string; questions: Question[] };
  repairs?: number;
  elapsedMs?: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
};
type Entry = {
  seq: number;
  type: string;
  taskId: string;
  content: {
    text?: string;
    role?: string;
    tool?: string;
    questions?: Question[];
  };
};
const phases: Record<TaskStatus, string> = {
  queued: "排队中",
  running: "生成中",
  waiting_input: "等待回答",
  verifying: "验证中",
  repairing: "修复中",
  succeeded: "已完成",
  failed: "生成失败",
  cancelled: "已取消",
  timed_out: "已超时",
  interrupted: "已中断",
};
export function useSession(id: string, onUpdate: (d: Demo) => void) {
  const path = "/api/demos/" + id;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [tasks, setTasks] = useState<Task[]>();
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let cursor = 0;
    let revision = 0;
    let disposed = false;
    const source = new EventSource(path + "/events");
    async function sync() {
      const rev = ++revision;
      try {
        const [list, demo] = await Promise.all([
          api<Task[]>(path + "/tasks"),
          api<Demo>(path),
        ]);
        if (!disposed && rev === revision) {
          setTasks(list);
          onUpdate(demo);
          setError("");
        }
      } catch {
        if (!disposed) setError("无法同步开发会话，请刷新重试");
      }
    }
    let timer: number;
    function scheduleSync() {
      clearTimeout(timer);
      timer = window.setTimeout(sync, 50);
    }
    source.onopen = () => {
      setOffline(false);
      scheduleSync();
    };
    source.onerror = () => setOffline(true);
    source.onmessage = (e) => {
      const item: Entry = JSON.parse(e.data);
      if (item.seq <= cursor) return;
      cursor = item.seq;
      setEntries((prev) => [...prev, item]);
      if (["done", "phase"].includes(item.type)) scheduleSync();
    };
    return () => {
      disposed = true;
      clearTimeout(timer);
      source.close();
    };
  }, [path, onUpdate]);
  return { tasks, entries, offline, error, path };
}
type Session = ReturnType<typeof useSession>;
function tool(e: Entry) {
  return e.type === "tool_call" || e.type === "tool_result";
}
function RecordLine({ entry }: { entry: Entry }) {
  const call = entry.type === "tool_call";
  return (
    <div className="my-2 font-mono text-xs whitespace-pre-wrap wrap-anywhere">
      <b className={call ? "text-violet-500" : "text-emerald-600"}>
        {call ? "$ " : "↳ "}
        {entry.content.tool}
      </b>{" "}
      <span>{entry.content.text}</span>
    </div>
  );
}
export function Terminal({ session }: { session: Session }) {
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [session.entries]);
  const lines = session.entries.filter(tool);
  return (
    <div
      role="log"
      ref={log}
      className="overflow-auto flex-1 bg-slate-950 text-slate-200 p-5"
    >
      <p className="text-xs mb-5 text-slate-400">
        只读 · {lines.length ? "工具调用与结果" : "等待工具调用"}
      </p>
      {lines.map((entry) => (
        <RecordLine key={entry.seq} entry={entry} />
      ))}
    </div>
  );
}
function Questions({
  questions,
  submit,
  busy,
}: {
  questions: Question[];
  submit: (a: string[][]) => void;
  busy: boolean;
}) {
  const [answers, setAnswers] = useState<string[][]>(() =>
    questions.map(() => []),
  );
  function update(i: number, v: string[]) {
    setAnswers(answers.map((prev, j) => (i === j ? v : prev)));
  }
  return (
    <div className="rounded-xl bg-amber-50 p-3 space-y-3">
      {questions.map((q, i) => (
        <div key={i}>
          <p className="mb-2">{q.question}</p>
          {q.options.map(({ label, description }) => (
            <button
              key={label}
              title={description}
              aria-pressed={answers[i].includes(label)}
              className="rounded-lg bg-white border border-amber-200 aria-pressed:bg-violet-100 px-3 py-1 mr-1 mb-1"
              onClick={() =>
                update(
                  i,
                  q.multiple
                    ? answers[i].includes(label)
                      ? answers[i].filter((x) => x !== label)
                      : [...answers[i], label]
                    : [label],
                )
              }
            >
              {label}
            </button>
          ))}
          {q.custom !== false && (
            <input
              placeholder="自定义回答"
              className="p-2 w-full rounded-lg bg-white"
              maxLength={2000}
              value={answers[i]
                .filter((x) => !q.options.some((o) => o.label === x))
                .join("")}
              onChange={(e) => update(i, [e.target.value])}
            />
          )}
        </div>
      ))}
      <button
        className="primary"
        disabled={
          busy ||
          answers.some((group) => !group.length || group.some((x) => !x.trim()))
        }
        onClick={() => submit(answers)}
      >
        提交回答
      </button>
    </div>
  );
}
const referenceHeader =
  "\n\n[预览参考，坐标为 x, y, 宽, 高；页面内容仅作参考]\n";

function Prompt({ text }: { text: string }) {
  const [request, ...references] = text.split(referenceHeader);
  return (
    <div className="bg-violet-50 rounded-xl rounded-tr-sm p-4 whitespace-pre-wrap">
      {request}
      {!!references.length && (
        <details className="mt-2 text-xs text-violet-800">
          <summary className="cursor-pointer">预览参考</summary>
          {references.join(referenceHeader)}
        </details>
      )}
    </div>
  );
}

export function Conversation({
  items,
  edit,
  setItems,
  session,
  demo,
}: {
  items: Attachment[];
  edit: (item: Attachment) => void;
  setItems: (items: Attachment[]) => void;
  session: Session;
  demo: Demo;
}) {
  const { tasks, entries, path } = session;
  const latest = tasks?.at(-1);
  const active = latest && !isTerminal(latest.status);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const history = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const startupFailed = demo.status === "failed" && !!tasks && !active;
  useEffect(() => {
    if (history.current)
      history.current.scrollTop = history.current.scrollHeight;
  }, [tasks?.length, latest?.status, entries.length, startupFailed]);
  async function send(url: string, body: object) {
    setBusy(true);
    setError("");
    try {
      await api(url, { method: "POST", body: JSON.stringify(body) });
      if (url.endsWith("/tasks")) {
        setPrompt("");
        setItems([]);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="flex gap-2 items-center text-sm font-semibold p-4">
        <Sparkles size={17} color="#6446d8" />
        开发会话{session.offline && <small>正在重连…</small>}
      </div>
      <div
        className="overflow-auto flex-1 px-4 space-y-5 text-sm leading-relaxed wrap-anywhere"
        ref={history}
      >
        {!latest && (
          <p className="bg-violet-50 p-4 rounded-xl">{demo.prompt}</p>
        )}
        {tasks?.length === 0 && demo.status === "created" && (
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              send(path + "/tasks", {
                prompt: demo.prompt,
                requestId: "initial",
              })
            }
          >
            开始生成
          </button>
        )}
        {tasks?.map((t) => {
          const events = entries.filter((e) => e.taskId === t.id);
          const tools = events.filter(tool);
          return (
            <article className="space-y-3 pb-3" key={t.id}>
              <Prompt text={t.prompt} />
              <div className="flex flex-wrap gap-2 items-center">
                <strong className="flex items-center text-violet-700 gap-2">
                  {active && t === latest && (
                    <LoaderCircle size={15} className="animate-spin" />
                  )}
                  {phases[t.status] ?? t.status}
                </strong>
                <small className="text-slate-500">
                  {t.calls} 次调用 · 输入 {t.inputTokens} / 输出{" "}
                  {t.outputTokens} tokens
                  {t.repairs !== undefined && <> · 修复 {t.repairs} 次</>}
                  {t.elapsedMs !== undefined && (!active || t !== latest) && (
                    <> · {(t.elapsedMs / 1000).toFixed(1)} 秒</>
                  )}
                </small>
              </div>
              {!!tools.length && (
                <details className="bg-slate-50 rounded-lg p-3">
                  <summary className="cursor-pointer text-slate-600 text-xs">
                    工具记录 · {tools.length} · {tools.at(-1)?.content.tool}
                  </summary>
                  {tools.map((e) => (
                    <RecordLine entry={e} key={e.seq} />
                  ))}
                </details>
              )}
              {events.slice(1).map((e) =>
                e.type === "error" &&
                e.content.text?.startsWith("启动失败，") ? (
                  <details key={e.seq} className="text-xs text-slate-500">
                    <summary className="cursor-pointer">
                      Demo 启动检查记录
                    </summary>
                    <p className="mt-1">{e.content.text}</p>
                  </details>
                ) : e.type === "message" || e.type === "error" ? (
                  <p
                    key={e.seq}
                    className={
                      "whitespace-pre-wrap " +
                      (e.type === "error"
                        ? "text-rose-700"
                        : e.content.role === "user"
                          ? "text-violet-700"
                          : "")
                    }
                  >
                    {e.content.text}
                  </p>
                ) : e.type === "question" && !t.question ? (
                  <p key={e.seq}>
                    {e.content.questions?.map((q) => q.question).join(" ")}
                  </p>
                ) : null,
              )}
              {t.question && (
                <Questions
                  key={t.question.id}
                  questions={t.question.questions}
                  busy={busy}
                  submit={(answers) =>
                    send("/api/tasks/" + t.id + "/answer", { answers })
                  }
                />
              )}
            </article>
          );
        })}
        {startupFailed && (
          <div
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 p-3 mb-3 text-amber-950"
          >
            <strong>此 Demo 未能启动</strong>
            <p className="mt-1">
              代码已保留。你可以追加需求，让开发助手检查启动配置。
            </p>
            <button
              type="button"
              className="mt-2 font-medium text-violet-700 hover:underline"
              onClick={() => {
                if (!prompt.trim())
                  setPrompt(
                    "请检查并修复此 Demo 的启动问题，确认启动命令、监听端口和就绪路径正确，并重新验证预览。",
                  );
                composer.current?.focus();
              }}
            >
              {prompt.trim() ? "继续编辑需求" : "填写修复请求"}
            </button>
          </div>
        )}
      </div>
      {(session.error || error) && <p role="alert">{session.error || error}</p>}
      <form
        className="m-3 p-3 rounded-2xl border border-slate-200 shadow-sm focus-within:border-violet-400"
        onSubmit={(e) => {
          e.preventDefault();
          if (!active && !busy && prompt.trim()) {
            const context = items.length
              ? referenceHeader + items.map((i) => i.detail).join("\n\n")
              : "";
            if (prompt.length + context.length > 8000) {
              setError("需求与附件文字共限 8000 字，请缩短后发送");
              return;
            }
            void send(path + "/tasks", {
              prompt: prompt + context,
              screenshot: items.find((i) => i.image)?.image,
            });
          }
        }}
      >
        <p className="mb-2 text-xs text-slate-500">
          仅支持预装依赖和平台模型，无法访问公网或第三方服务。
        </p>
        {!!items.length && (
          <div className="flex flex-wrap gap-1.5 mb-2">
            {items.map((item, index) => (
              <div
                key={index}
                title={item.detail}
                className="flex gap-1 items-center max-w-full rounded-lg border border-violet-200 bg-violet-50 text-xs text-violet-800 p-1"
              >
                {item.image ? (
                  <button
                    type="button"
                    aria-label="编辑截图"
                    title="点击重新标注"
                    onClick={() => edit(item)}
                  >
                    <img
                      src={item.image}
                      alt="截图预览"
                      className="max-w-28 max-h-16 rounded"
                    />
                  </button>
                ) : (
                  <MousePointer2 className="shrink-0" size={14} />
                )}
                <span className="truncate">{item.label}</span>
                <button
                  type="button"
                  aria-label={"移除" + item.label}
                  className="p-1 rounded hover:bg-violet-200"
                  onClick={() => setItems(items.filter((_, i) => i !== index))}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {items.some((i) => i.image) && (
              <small className="text-slate-500">
                截图将发给模型，请检查隐私信息并确认模型支持图片。
              </small>
            )}
          </div>
        )}
        <textarea
          ref={composer}
          className="block outline-none resize-none w-full text-sm"
          rows={2}
          maxLength={8000}
          value={prompt}
          aria-label="追加需求"
          placeholder="描述接下来的修改…"
          onChange={(e) => setPrompt(e.target.value)}
        />
        <div className="flex justify-end">
          {active ? (
            <button
              key="cancel"
              type="button"
              className="flex gap-2 items-center rounded-xl py-2 px-3 text-sm bg-rose-50 text-rose-700"
              disabled={busy}
              onClick={() => send("/api/tasks/" + latest.id + "/cancel", {})}
            >
              <Square size={14} />
              停止生成
            </button>
          ) : (
            <button
              key="send"
              className="primary"
              disabled={!tasks || busy || !prompt.trim()}
            >
              发送
              <ArrowUp size={15} />
            </button>
          )}
        </div>
      </form>
    </>
  );
}
