import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  ArrowUpRight,
  Square,
  Circle,
  Pencil,
  Type,
  Undo2,
  Redo2,
  Check,
  Scan,
} from "lucide-react";

const tools = [
  ["箭头", ArrowUpRight, "从起点拖向想指出的位置"],
  ["矩形", Square, "拖动框出重点区域"],
  ["圆圈", Circle, "拖动圈出重点区域"],
  ["画笔", Pencil, "按住并拖动绘制"],
  ["文字", Type, "点击图片放置文字，按回车确认"],
] as const;
const colors = [
  ["红色", "#ef303d"],
  ["橙色", "#ff9200"],
  ["绿色", "#059669"],
  ["蓝色", "#1764f5"],
  ["黑色", "#172033"],
  ["白色", "#ffffff"],
];
type Tool = (typeof tools)[number][0];
type Point = { x: number; y: number };
type Mark = { tool: Tool; color: string; points: Point[]; text?: string };
export type Drawing = { source: string; marks: Mark[] };

function draw(ctx: CanvasRenderingContext2D, mark: Mark) {
  const { tool, points, color, text } = mark;
  const { x, y } = points[0];
  const end = points.at(-1)!;
  const dx = end.x - x,
    dy = end.y - y;
  const weight = Math.max(2, Math.min(5, ctx.canvas.width / 180));
  ctx.save();
  ctx.lineWidth = weight;
  ctx.strokeStyle = ctx.fillStyle = color;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.shadowColor = "rgba(0,0,0,.22)";
  ctx.shadowBlur = 2;
  ctx.beginPath();
  if (tool === "文字" && text) {
    const size = Math.min(ctx.canvas.height, Math.max(16, weight * 7));
    ctx.font = "bold " + size + "px system-ui, sans-serif";
    ctx.textBaseline = "top";
    const max = ctx.canvas.width - 4;
    const left = Math.max(
      2,
      Math.min(x, ctx.canvas.width - ctx.measureText(text).width - 2),
    );
    const top = Math.min(y, ctx.canvas.height - size);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color === "#ffffff" ? "#263047" : "rgba(255,255,255,.96)";
    ctx.strokeText(text, left, top, max);
    ctx.fillText(text, left, top, max);
  } else if (tool === "矩形") {
    ctx.strokeRect(x, y, dx, dy);
  } else if (tool === "圆圈") {
    ctx.ellipse(
      x + dx / 2,
      y + dy / 2,
      Math.abs(dx / 2),
      Math.abs(dy / 2),
      0,
      0,
      2 * Math.PI,
    );
    ctx.stroke();
  } else if (tool === "箭头") {
    const length = Math.hypot(dx, dy);
    const head = Math.min(length * 0.5, weight * 5);
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.moveTo(0, 0);
    ctx.lineTo(length - head * 0.65, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(length, 0);
    ctx.lineTo(length - head, head * 0.47);
    ctx.lineTo(length - head * 0.75, 0);
    ctx.lineTo(length - head, -head * 0.47);
    ctx.fill();
  } else if (tool === "画笔") {
    ctx.moveTo(x, y);
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.restore();
}

function point(e: PointerEvent<HTMLCanvasElement>) {
  const canvas = e.currentTarget;
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.max(
      0,
      Math.min(
        canvas.width,
        ((e.clientX - rect.left) * canvas.width) / rect.width,
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        canvas.height,
        ((e.clientY - rect.top) * canvas.height) / rect.height,
      ),
    ),
  };
}

export function AnnotationEditor({
  drawing,
  cancel,
  save,
}: {
  drawing: Drawing;
  cancel: () => void;
  save: (drawing: Drawing, image: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [base, setBase] = useState<HTMLImageElement>();
  const [history, setHistory] = useState(drawing.marks);
  const [cursor, setCursor] = useState(history.length);
  const [tool, setTool] = useState<Tool>("箭头");
  const [color, setColor] = useState(colors[0][1]);
  const [draft, setDraft] = useState<Mark>();
  const [error, setError] = useState("");
  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    const image = new Image();
    image.onload = () => setBase(image);
    image.onerror = () => setError("无法读取截图，请重新框选");
    image.src = drawing.source;
    return () => {
      modal.close();
    };
  }, [drawing.source]);
  useLayoutEffect(() => {
    if (!base) return;
    const ctx = canvas.current!.getContext("2d")!;
    ctx.drawImage(base, 0, 0);
    for (const mark of history.slice(0, cursor)) draw(ctx, mark);
    if (draft) draw(ctx, draft);
  }, [base, history, cursor, draft]);

  function add(mark: Mark) {
    setDraft(undefined);
    if (mark.tool === "文字" && !mark.text?.trim()) return;
    setHistory([...history.slice(0, cursor), mark]);
    setCursor(cursor + 1);
    setError("");
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const { points, tool } = draft!;
    return {
      ...draft!,
      points: [...(tool === "画笔" ? points : [points[0]]), point(e)],
    };
  }
  function complete() {
    const marks = history.slice(0, cursor);
    let image = drawing.source;
    if (marks.length) {
      for (const quality of [0.94, 0.86, 0.74, 0.6]) {
        image = canvas.current!.toDataURL("image/jpeg", quality);
        if (image.length <= 900000) break;
      }
    }
    if (image.length > 900000) {
      setError("图片过大，请缩小截图范围");
      return;
    }
    save({ source: drawing.source, marks }, image);
  }
  const undo = () => setCursor(Math.max(0, cursor - 1));
  const redo = () => setCursor(Math.min(history.length, cursor + 1));
  const button =
    "flex items-center justify-center gap-1.5 rounded-lg px-2.5 h-9 hover:bg-slate-100 aria-pressed:bg-violet-100 aria-pressed:text-violet-800";
  return (
    <dialog
      ref={dialog}
      aria-label="编辑截图"
      className="m-auto w-[min(960px,96vw)] rounded-2xl shadow-2xl backdrop:bg-slate-950/60 backdrop:backdrop-blur-sm text-slate-800 text-sm"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
      onKeyDown={(e) => {
        if (
          e.target instanceof HTMLInputElement ||
          draft ||
          !(e.ctrlKey || e.metaKey)
        )
          return;
        const key = e.key.toLowerCase();
        if (key === "z" || key === "y") {
          e.preventDefault();
          if (e.shiftKey || key === "y") redo();
          else undo();
        }
      }}
    >
      <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-100">
        <Scan size={18} className="text-violet-600" />
        <h2 className="font-semibold mr-auto">截图标注</h2>
        <button className={button} onClick={cancel}>
          取消
        </button>
        <button className="primary" disabled={!base} onClick={complete}>
          <Check size={16} />
          完成
        </button>
      </div>
      <div className="flex items-center flex-wrap justify-center gap-x-3 gap-y-2 px-2 py-2">
        <div className="flex gap-0.5">
          {tools.map(([name, Icon]) => (
            <button
              key={name}
              aria-label={name}
              title={name}
              aria-pressed={tool === name}
              className={button}
              onClick={() => setTool(name)}
            >
              <Icon size={17} />
              <span className="max-md:hidden">{name}</span>
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          {colors.map(([name, value]) => (
            <button
              key={name}
              aria-label={name}
              title={name}
              aria-pressed={color === value}
              onClick={() => setColor(value)}
              className="grid place-items-center size-7 rounded-full border-2 border-transparent aria-pressed:border-violet-500"
            >
              <span
                className="size-5 rounded-full border border-black/10"
                style={{ backgroundColor: value }}
              />
            </button>
          ))}
        </div>
        <div className="flex">
          <button
            aria-label="撤销"
            title="撤销 (Ctrl / ⌘ Z)"
            className={button}
            disabled={!cursor}
            onClick={undo}
          >
            <Undo2 size={18} />
          </button>
          <button
            aria-label="重做"
            title="重做 (Ctrl / ⌘ Shift Z)"
            className={button}
            disabled={cursor === history.length}
            onClick={redo}
          >
            <Redo2 size={18} />
          </button>
        </div>
      </div>
      <div className="bg-slate-100 grid place-items-center p-4 min-h-40">
        {base && (
          <div className="relative">
            <canvas
              ref={canvas}
              width={base.naturalWidth}
              height={base.naturalHeight}
              aria-label="截图标注画布"
              className="block max-w-[84vw] max-h-[min(58dvh,640px)] shadow-md select-none touch-none"
              style={{
                cursor: tool === "文字" ? "text" : "crosshair",
                width:
                  "min(84vw, 880px, " +
                  (base.width / base.height) * 58 +
                  "dvh, " +
                  (base.width / base.height) * 640 +
                  "px)",
                height: "auto",
              }}
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0 || draft) return;
                if (tool === "文字") return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setDraft({ tool, color, points: [point(e)] });
              }}
              onPointerMove={(e) => {
                if (e.isPrimary && draft && draft.tool !== "文字")
                  setDraft(move(e));
              }}
              onPointerCancel={() => setDraft(undefined)}
              onPointerUp={(e) => {
                if (!e.isPrimary || e.button !== 0) return;
                if (tool === "文字") {
                  setDraft({ tool, color, points: [point(e)] });
                  return;
                }
                if (!draft) return;
                const final = move(e);
                const [a, b] = final.points;
                if (
                  final.points.length === 2 &&
                  Math.hypot(a.x - b.x, a.y - b.y) < 1
                )
                  setDraft(undefined);
                else add(final);
              }}
            />
            {draft?.tool === "文字" && (
              <input
                autoFocus
                aria-label="标注文字"
                placeholder="输入文字，回车确认"
                maxLength={80}
                className="absolute bg-white border-2 border-violet-500 shadow-lg rounded-md px-2 py-1.5 w-48 max-w-full outline-none"
                style={{
                  left:
                    "max(0px,min(" +
                    (draft.points[0].x / base.width) * 100 +
                    "%,100% - 12rem))",
                  top:
                    "min(" +
                    (draft.points[0].y / base.height) * 100 +
                    "%,100% - 2.5rem)",
                }}
                onBlur={(e) =>
                  add({ ...draft, text: e.currentTarget.value.trim() })
                }
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setDraft(undefined);
                  }
                }}
              />
            )}
          </div>
        )}
      </div>
      <div className="flex justify-between px-4 py-3 text-xs text-slate-500">
        <span className={error ? "text-rose-600" : ""}>
          {error || tools.find(([name]) => name === tool)?.[2]}
        </span>
        <span>已标注 {cursor} 处</span>
      </div>
    </dialog>
  );
}
