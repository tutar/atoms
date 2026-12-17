import { AnnotationEditor } from "./AnnotationEditor";
import { Conversation, Terminal, useSession } from "./Session";
import { lazy, Suspense } from "react";
const Code = lazy(() => import("./Code"));
import { isTerminal, type Demo } from "@atoms/shared";
import { Picker, type Attachment, type Mode } from "./Picker";
import { useState, useCallback } from "react";
import {
  Scan,
  MousePointer2,
  Monitor,
  Tablet,
  Smartphone,
  RefreshCw,
  ExternalLink,
  GripVertical,
} from "lucide-react";
export function Preview({
  id,
  width = 0,
  editable = false,
}: {
  id: string;
  width?: number;
  editable?: boolean;
}) {
  return (
    <iframe
      title="Demo 预览"
      name={editable ? "atoms-workbench" : undefined}
      className="h-full mx-auto max-w-full bg-white"
      style={{ width: width || "100%" }}
      sandbox="allow-scripts allow-forms"
      src={"/runtime/" + id + "/"}
    />
  );
}
const devices = [
  ["桌面", Monitor, 0],
  ["平板", Tablet, 768],
  ["手机", Smartphone, 390],
] as const;
export default function Workbench({
  demo,
  onUpdate,
}: {
  demo: Demo;
  onUpdate: (d: Demo) => void;
}) {
  const session = useSession(demo.id, onUpdate);
  const [tab, setTab] = useState("预览");
  const done = session.entries.findLast((e) => e.type === "done")?.seq ?? 0;
  const change =
    session.entries.findLast((e) => e.type === "file_change")?.seq ?? 0;

  const [mode, setMode] = useState<Mode>();
  const [items, setItems] = useState<Attachment[]>([]);
  const [editing, setEditing] = useState<Attachment>();
  const finish = useCallback((item?: Attachment) => {
    setMode(undefined);
    if (item?.image) {
      setEditing(item);
      return;
    }
    if (item) {
      setItems((prev) => [...prev, item]);
      document
        .querySelector<HTMLTextAreaElement>('textarea[aria-label="追加需求"]')
        ?.focus();
    }
  }, []);
  const [split, setSplit] = useState(34);
  const [width, setWidth] = useState(0);
  const [version, refresh] = useState(0);
  const ready = demo.status === "ready";
  const latest = session.tasks?.at(-1);
  const pending = !session.tasks || (latest && !isTerminal(latest.status));
  function resize(value: number) {
    setSplit(Math.min(62, Math.max(22, Math.round(value))));
  }
  return (
    <main className="flex flex-col md:flex-row h-[calc(100dvh-64px)]">
      <section
        aria-label="开发会话"
        className="flex flex-col min-h-0 max-md:!w-full max-md:h-[46%]"
        style={{ width: split + "%" }}
      >
        {editing?.image && (
          <AnnotationEditor
            drawing={editing.drawing ?? { source: editing.image, marks: [] }}
            cancel={() => setEditing(undefined)}
            save={(drawing, image) => {
              const next = { ...editing, drawing, image };
              setItems((prev) =>
                prev.includes(editing)
                  ? prev.map((i) => (i === editing ? next : i))
                  : [...prev, next],
              );
              setEditing(undefined);
              requestAnimationFrame(() =>
                document
                  .querySelector<HTMLTextAreaElement>(
                    'textarea[aria-label="追加需求"]',
                  )
                  ?.focus(),
              );
            }}
          />
        )}
        <Conversation
          edit={setEditing}
          items={items}
          setItems={setItems}
          session={session}
          demo={demo}
        />
      </section>
      <div
        role="separator"
        aria-label="调整分栏"
        aria-orientation="vertical"
        aria-valuenow={split}
        aria-valuemin={22}
        aria-valuemax={62}
        tabIndex={0}
        className="hidden md:grid w-3 place-items-center cursor-col-resize bg-slate-100 text-slate-400 hover:bg-violet-100 touch-none"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize((e.clientX / innerWidth) * 100);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") resize(split - 3);
          if (e.key === "ArrowRight") resize(split + 3);
        }}
      >
        <GripVertical size={12} />
      </div>
      <section className="flex flex-col flex-1 min-w-0 min-h-0 bg-slate-100">
        <div className="flex flex-wrap items-center gap-1 bg-white px-4 py-2 text-sm text-slate-600">
          <div className="mr-auto flex rounded-xl bg-slate-100 p-1">
            {["预览", "代码", "Terminal"].map((label) => (
              <button
                className="rounded-lg px-3 py-1.5 aria-pressed:text-violet-700 aria-pressed:bg-white aria-pressed:shadow-sm"
                aria-pressed={label === tab}
                key={label}
                onClick={() => {
                  setMode(undefined);
                  setTab(label);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === "预览" && ready && (
            <>
              <span className="text-emerald-700 mr-3">已就绪</span>
              {(
                [
                  ["选择元素", MousePointer2],
                  ["区域截图", Scan],
                ] as const
              ).map(([name, Icon]) => {
                const limit =
                  items.length >= 4 ||
                  (name === "区域截图" && items.some((i) => i.image));
                return (
                  <button
                    key={name}
                    title={limit ? "请先移除已有附件" : name}
                    disabled={limit}
                    aria-pressed={mode === name}
                    className="flex gap-1 items-center rounded-lg px-2 py-1.5 text-xs font-medium hover:bg-violet-50 aria-pressed:bg-violet-600 aria-pressed:text-white disabled:opacity-40"
                    onClick={() => setMode(mode === name ? undefined : name)}
                  >
                    <Icon size={16} />
                    {name}
                  </button>
                );
              })}
              {devices.map(([label, Icon, size]) => (
                <button
                  className="rounded-md p-2 aria-pressed:bg-violet-100 aria-pressed:text-violet-700 hover:bg-slate-100"
                  key={label}
                  aria-label={label}
                  title={label}
                  aria-pressed={width === size}
                  onClick={() => setWidth(size)}
                >
                  <Icon size={17} />
                </button>
              ))}
              <button
                aria-label="刷新"
                title="刷新"
                className="p-2 hover:text-violet-700"
                onClick={() => refresh(version + 1)}
              >
                <RefreshCw size={17} />
              </button>
              <a
                href={"/share/" + demo.id + "/"}
                target="_blank"
                rel="noopener noreferrer"
                className="primary"
              >
                分享链接
              </a>
              <a
                href={"/preview/" + demo.id + "/"}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 hover:text-violet-700"
              >
                <ExternalLink size={16} />
                独立打开
              </a>
            </>
          )}
        </div>
        {tab === "代码" && (
          <Suspense fallback="加载源码…">
            <Code path={session.path} version={Math.max(change, done)} />
          </Suspense>
        )}
        {tab === "Terminal" && <Terminal session={session} />}
        <div hidden={tab !== "预览"} className="flex-1 min-h-0 p-3">
          {ready ? (
            <div
              className="relative h-full mx-auto max-w-full"
              style={{ width: width || "100%" }}
              key={version + "-" + done}
            >
              <Preview editable id={demo.id} />
              {mode && (
                <Picker key={mode + "-" + width} mode={mode} finish={finish} />
              )}
            </div>
          ) : (
            <div
              role="status"
              className="flex flex-col gap-3 items-center justify-center h-full text-slate-500 text-sm text-center"
            >
              <Monitor size={28} className="text-slate-400" />
              {latest?.status === "repairing" ? (
                <p>正在修复此 Demo，修复后将自动更新预览</p>
              ) : demo.status === "failed" && !pending ? (
                <div>
                  <p className="font-medium text-slate-700">
                    暂时无法预览此 Demo
                  </p>
                  <p className="mt-1 text-xs">请在开发会话中查看详情</p>
                </div>
              ) : (
                <p>
                  {demo.status === "starting"
                    ? "正在启动此 Demo…"
                    : "作品启动后将在这里显示"}
                </p>
              )}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
