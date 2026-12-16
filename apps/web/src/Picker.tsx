import type { Drawing } from "./AnnotationEditor";
import { useEffect, useRef, useState, type PointerEvent } from "react";
export type Mode = "选择元素" | "区域截图";
export type Attachment = {
  label: string;
  detail: string;
  image?: string;
  drawing?: Drawing;
};
type Point = { x: number; y: number };
type Box = Point & { width: number; height: number };
type Hit = Box & { selector: string; label: string; css: string };

function point(e: PointerEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  return {
    x: Math.round(Math.max(0, Math.min(e.clientX - r.left, r.width - 1))),
    y: Math.round(Math.max(0, Math.min(e.clientY - r.top, r.height - 1))),
  };
}
function region(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}
function position(b: Box) {
  return [b.x, b.y, b.width, b.height].map(Math.round).join(", ");
}
export function Picker({
  mode,
  finish,
}: {
  mode: Mode;
  finish: (item?: Attachment) => void;
}) {
  const [box, setBox] = useState<Box>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const start = useRef<Point>(null);
  const pending = useRef<MessagePort>(null);
  const timer = useRef<number>(0);
  function clear() {
    pending.current?.close();
    clearTimeout(timer.current);
  }
  useEffect(() => {
    const cancel = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", cancel);
    return () => {
      clear();
      window.removeEventListener("keydown", cancel);
    };
  }, [finish]);
  const shot = mode === "区域截图";
  function inspect(node: HTMLDivElement, area: Point | Box, commit: boolean) {
    clear();
    const frame = node.parentElement!.querySelector("iframe")!;
    const { port1, port2 } = new MessageChannel();
    pending.current = port1;
    if (commit) setBusy(true);
    const fail = (text: string) => {
      clear();
      setBusy(false);
      setNotice(text);
    };
    timer.current = window.setTimeout(
      () => fail("未收到预览响应，请刷新后重试"),
      shot ? 10000 : 2500,
    );
    const viewport = frame.clientWidth + "×" + frame.clientHeight;
    port1.onmessage = ({ data }) => {
      clear();
      if ("width" in area) {
        if (
          typeof data?.image !== "string" ||
          !data.image.startsWith("data:image/jpeg;base64,/9j/")
        )
          return fail("截图失败，请重试或使用选择元素");
        if (data.image.length > 900000) return fail("图片过大，请缩小选区");
        finish({
          label: "区域截图",
          detail: "截图 · 视口 " + viewport + " · 选区 " + position(area),
          image: data.image,
        });
        return;
      }
      const hit: Hit = data;
      if (
        !hit ||
        ![hit.x, hit.y, hit.width, hit.height].every(Number.isFinite) ||
        ![hit.label, hit.selector, hit.css].every(
          (v) => typeof v === "string" && v.length <= 600,
        )
      )
        return fail("未找到元素，请重新选择");
      setBox(hit);
      setNotice(hit.label);
      if (commit)
        finish({
          label: hit.label,
          detail: [
            hit.label,
            hit.selector,
            hit.css,
            "视口 " + viewport + " · 元素 " + position(hit),
          ].join("\n"),
        });
    };
    frame.contentWindow?.postMessage({ type: "atoms:inspect", ...area }, "*", [
      port2,
    ]);
  }
  return (
    <div
      className="absolute inset-0 touch-none cursor-crosshair overflow-hidden ring-2 ring-violet-500 select-none"
      aria-label={mode + "选区"}
      onPointerDown={(e) => {
        if (busy || e.button !== 0 || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = point(e);
        setNotice("");
      }}
      onPointerMove={(e) => {
        if (busy || !e.isPrimary) return;
        if (!shot) inspect(e.currentTarget, point(e), false);
        else if (start.current) setBox(region(start.current, point(e)));
      }}
      onPointerCancel={() => {
        start.current = null;
        setBox(undefined);
      }}
      onPointerUp={(e) => {
        if (!start.current || busy || !e.isPrimary) return;
        const end = point(e);
        const rect = region(start.current, end);
        start.current = null;
        if (shot && Math.min(rect.width, rect.height) < 5) {
          setNotice("请拖动框选截图区域");
          return;
        }
        inspect(e.currentTarget, shot ? rect : end, true);
      }}
    >
      {box && (
        <div
          className="absolute pointer-events-none border-2 border-violet-600 bg-violet-400/10"
          style={{
            left: box.x,
            top: box.y,
            width: box.width,
            height: box.height,
            boxShadow: shot ? "0 0 0 9999px #11182766" : undefined,
          }}
        />
      )}
      <div
        role="status"
        className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[95%] truncate rounded-lg bg-slate-900 px-3 py-2 text-xs text-white pointer-events-none"
      >
        {busy
          ? "正在添加…"
          : notice || (shot ? "拖动框选截图区域" : "点击元素添加到对话")}{" "}
        · Esc 取消
      </div>
    </div>
  );
}
