import { Conversation, Terminal, useSession } from "./Session";
import { lazy, Suspense } from "react";
const Code = lazy(() => import("./Code"));
import type { Demo } from "@atoms/shared";
import { useState } from "react";
import {
  Monitor,
  Tablet,
  Smartphone,
  RefreshCw,
  ExternalLink,
  GripVertical,
} from "lucide-react";
export function Preview({ id, width = 0 }: { id: string; width?: number }) {
  return (
    <iframe
      title="Demo 预览"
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

  const [split, setSplit] = useState(34);
  const [width, setWidth] = useState(0);
  const [version, refresh] = useState(0);
  const ready = demo.status === "ready";
  function resize(value: number) {
    setSplit(Math.min(62, Math.max(22, Math.round(value))));
  }
  return (
    <main className="flex flex-col md:flex-row h-[calc(100dvh-64px)]">
      <section
        className="flex flex-col min-h-0 max-md:!w-full max-md:h-[46%]"
        style={{ width: split + "%" }}
      >
        <Conversation session={session} demo={demo} />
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
                onClick={() => setTab(label)}
              >
                {label}
              </button>
            ))}
          </div>
          {tab === "预览" && ready && (
            <>
              <span className="text-emerald-700 mr-3">已就绪</span>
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
            <Preview key={version + "-" + done} id={demo.id} width={width} />
          ) : demo.status === "failed" ? (
            <p role="alert">应用启动失败，请检查运行配置与就绪路径。</p>
          ) : (
            <p className="grid place-items-center h-full text-slate-500 text-sm">
              {demo.status === "starting"
                ? "正在启动…"
                : "作品启动后将在这里显示"}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
