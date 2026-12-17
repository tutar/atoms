import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import {
  Atom,
  ArrowUp,
  CalendarDays,
  Utensils,
  ListChecks,
  LayoutGrid,
  ShieldCheck,
  FolderOpen,
  ArrowLeft,
  Pencil,
  Square,
  RotateCw,
  Trash2,
} from "lucide-react";
import type { Demo } from "@atoms/shared";
import { api } from "./api";
import Workbench, { Preview } from "./Workbench";
import "./style.css";

const examples = [
  {
    label: "午餐投票",
    icon: Utensils,
    pattern: /餐厅|午餐/,
    prompt: "做一个团队午餐投票页，大家可以添加餐厅、投票，并实时查看排名。",
  },
  {
    label: "活动报名",
    icon: CalendarDays,
    pattern: /活动|报名/,
    prompt:
      "为周末徒步做一个活动报名页，展示集合时间、路线和剩余名额，支持报名和取消。",
  },
  {
    label: "任务看板",
    icon: ListChecks,
    pattern: /任务|看板/,
    prompt:
      "做一个任务看板，用拖拽把任务移到待办、进行中或已完成，支持按负责人筛选。",
  },
];
function Home() {
  const [items, setItems] = useState<Demo[]>();
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    api<Demo[]>("/api/demos")
      .then(setItems)
      .catch(() => setError("作品加载失败，请刷新重试"));
  }, []);
  async function create() {
    if (!items || busy || !prompt.trim()) return;
    setBusy(true);
    try {
      const demo = await api<Demo>("/api/demos", {
        method: "POST",
        body: JSON.stringify({ prompt }),
      });
      await api("/api/demos/" + demo.id + "/tasks", {
        method: "POST",
        body: JSON.stringify({ prompt: demo.prompt, requestId: "initial" }),
      }).catch(() => {});
      location.assign("/demo/" + demo.id);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="home">
      <header className="flex justify-between items-center">
        <a href="/" className="flex items-center gap-2 font-bold text-xl">
          <Atom size={30} color="#6042d9" />
          我的 Atoms
        </a>
        <span className="flex gap-1.5 items-center text-xs text-slate-600">
          <ShieldCheck size={16} />
          匿名工作台
        </span>
      </header>
      <main>
        <section className="hero">
          <h1>
            今天想做点<span>什么？</span>
          </h1>
          <p>用一句话描述想法，做成可以分享的网页。</p>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              void create();
            }}
          >
            <textarea
              aria-label="描述你的想法"
              placeholder="比如，做一个让同事一起决定午餐吃什么的投票页…"
              ref={input}
              maxLength={8000}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (
                  !e.nativeEvent.isComposing &&
                  (e.ctrlKey || e.metaKey) &&
                  e.key === "Enter"
                )
                  void create();
              }}
            />
            <div className="flex justify-between items-center">
              <span className="text-xs text-slate-500">⌘ / Ctrl + Enter</span>
              <button
                className="primary"
                disabled={!items || busy || !prompt.trim()}
              >
                {busy ? "创建中…" : "创建 Demo"}
                <ArrowUp size={18} />
              </button>
            </div>
          </form>
          {error && <p role="alert">{error}</p>}
          <div className="examples flex flex-wrap items-center justify-center gap-2">
            {examples.map(({ label, icon: Icon, prompt }) => (
              <button
                key={label}
                onClick={() => {
                  setPrompt(prompt);
                  input.current?.focus();
                }}
              >
                <Icon size={16} />
                {label}
              </button>
            ))}
          </div>
        </section>
        <section className="recent">
          <h2 className="flex items-center gap-2 font-semibold text-lg">
            <LayoutGrid size={19} />
            最近作品
          </h2>
          <p className="text-sm text-slate-500 mt-2">
            仅限当前浏览器管理，清除浏览器数据后无法找回。
          </p>
          {items?.length === 0 && (
            <div className="empty">
              <FolderOpen size={25} />
              创建第一个 Demo 后，就能在这里继续编辑
            </div>
          )}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-6">
            {items?.map((d) => {
              const Icon =
                examples.find((e) => e.pattern.test(d.prompt))?.icon ?? Atom;
              return (
                <a key={d.id} className="card" href={"/demo/" + d.id}>
                  <div
                    className="cover"
                    style={{
                      filter:
                        "hue-rotate(" + parseInt(d.id.slice(0, 2), 16) + "deg)",
                    }}
                  >
                    <Icon size={45} strokeWidth={1.5} />
                  </div>
                  <h3 className="truncate font-medium mt-3">{d.name}</h3>
                  <time className="text-xs text-slate-500">
                    {new Date(d.updatedAt).toLocaleString("zh-CN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </a>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}

function Editor({ id }: { id: string }) {
  const [demo, setDemo] = useState<Demo>();
  const [name, setName] = useState<string>();
  const [error, setError] = useState("");
  const path = "/api/demos/" + id;
  async function recoverLaunch(message: string) {
    const current = await api<Demo>(path).catch(() => undefined);
    if (current) setDemo(current);
    // Only the Demo launch error is already explained in the conversation.
    if (
      current?.status === "failed" &&
      (message === "应用未通过 HTTP 就绪检查" ||
        message.startsWith("运行环境启动失败，"))
    )
      return;
    setError(message);
  }
  useEffect(() => {
    api<Demo>(path + "/wake", { method: "POST" })
      .then(setDemo)
      .catch((e) => recoverLaunch(e.message));
  }, [path]);
  const [busy, setBusy] = useState(false);
  async function manage(action: "stop" | "restart" | "delete") {
    if (
      action === "delete" &&
      !confirm(
        "确定永久删除这个作品？源代码、业务数据和开发会话都会删除，分享链接将失效。",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      if (action === "delete") {
        await api(path, {
          method: "DELETE",
          body: JSON.stringify({ confirm: id }),
        });
        location.replace("/");
        return;
      }
      await api(path + "/" + action, { method: "POST" });
      if (action === "restart") location.reload();
      else setDemo(await api<Demo>(path));
    } catch (e) {
      if (action === "restart") await recoverLaunch((e as Error).message);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function rename() {
    try {
      setDemo(
        await api<Demo>(path, {
          method: "PATCH",
          body: JSON.stringify({ name }),
        }),
      );
      setName(undefined);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <header className="editor-header flex items-center gap-3">
        <a href="/" aria-label="返回首页">
          <ArrowLeft size={20} />
        </a>
        {demo &&
          (name === undefined ? (
            <>
              <h1 className="font-semibold truncate">{demo.name}</h1>
              <button aria-label="重命名" onClick={() => setName(demo.name)}>
                <Pencil size={16} />
              </button>
            </>
          ) : (
            <form
              className="flex items-center gap-3 min-w-0"
              onSubmit={(e) => {
                e.preventDefault();
                void rename();
              }}
            >
              <input
                className="border border-slate-300 rounded-lg p-2 min-w-0"
                autoFocus
                aria-label="作品名称"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
              />
              <button className="primary" disabled={!name.trim()}>
                保存
              </button>
              <button
                type="button"
                onClick={() => {
                  setName(undefined);
                  setError("");
                }}
              >
                取消
              </button>
            </form>
          ))}
        {demo && name === undefined && (
          <div className="ml-auto flex items-center gap-3 shrink-0 text-sm text-slate-600">
            {demo.status === "stopped" && <span>已停止运行</span>}
            {demo.status !== "stopped" && (
              <button
                disabled={busy}
                title="停止运行"
                aria-label="停止运行"
                onClick={() => manage("stop")}
              >
                <Square size={16} />
              </button>
            )}
            <button
              disabled={busy}
              title="重启并重建运行环境"
              aria-label="重启运行环境"
              onClick={() => manage("restart")}
            >
              <RotateCw size={16} />
            </button>
            <button
              disabled={busy}
              className="hover:text-red-600"
              title="删除作品"
              aria-label="删除作品"
              onClick={() => manage("delete")}
            >
              <Trash2 size={16} />
            </button>
          </div>
        )}
      </header>
      {error && <p role="alert">{error}</p>}
      {demo && <Workbench demo={demo} onUpdate={setDemo} />}
    </>
  );
}
const preview = location.pathname.match(
  /^\/(?:preview|share)\/([\w-]+)\/?$/,
)?.[1];
const id = location.pathname.match(/^\/demo\/([\w-]+)\/?$/)?.[1];
createRoot(document.getElementById("root")!).render(
  preview ? (
    <main className="h-dvh">
      <Preview id={preview} />
    </main>
  ) : id ? (
    <Editor id={id} />
  ) : (
    <Home />
  ),
);
