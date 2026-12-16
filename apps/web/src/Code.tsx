import { useState, useEffect } from "react";
import { FileCode, Folder } from "lucide-react";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/github.css";
import { api } from "./api";

function Tree({
  files,
  selected,
  select,
  prefix = "",
}: {
  files: string[];
  selected: string;
  select: (path: string) => void;
  prefix?: string;
}) {
  const names = new Set(
    files.map((path) => path.slice(prefix.length).split("/")[0]),
  );
  return Array.from(names, (name) => {
    const path = prefix + name;
    if (files.includes(path))
      return (
        <button
          key={name}
          className="flex gap-2 items-center p-2 w-full rounded-lg aria-pressed:bg-violet-100 aria-pressed:text-violet-800 hover:bg-slate-100"
          aria-pressed={selected === path}
          onClick={() => select(path)}
        >
          <FileCode size={15} />
          {name}
        </button>
      );
    return (
      <details open key={name}>
        <summary className="cursor-pointer p-1">
          <Folder className="inline mr-2" size={14} />
          {name}
        </summary>
        <div className="pl-3">
          <Tree
            prefix={path + "/"}
            files={files.filter((p) => p.startsWith(path + "/"))}
            selected={selected}
            select={select}
          />
        </div>
      </details>
    );
  });
}
export default function Code({
  path,
  version,
}: {
  path: string;
  version: number;
}) {
  const [files, setFiles] = useState<string[]>([]);
  const [selected, select] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setError("");
    api<{ data: string[] }>(path + "/files")
      .then(({ data }) => {
        if (!current) return;
        setFiles(data);
        select((prev) => (data.includes(prev) ? prev : (data[0] ?? "")));
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [path, version]);
  useEffect(() => {
    if (!selected) return;
    let current = true;
    setSource("");
    setError("");
    api<{ data: string }>(path + "/files?path=" + encodeURIComponent(selected))
      .then(({ data }) => {
        if (!current) return;
        const language = selected.split(".").at(-1)!;
        setSource(
          hljs.highlight(data, {
            language: hljs.getLanguage(language) ? language : "plaintext",
          }).value,
        );
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [path, selected, version]);
  return (
    <div className="flex flex-1 min-h-0 max-sm:flex-col gap-px bg-slate-200">
      <nav className="bg-white overflow-auto sm:w-1/4 max-sm:max-h-28 text-sm p-2">
        <Tree files={files} selected={selected} select={select} />
      </nav>
      <section
        className="flex flex-col min-h-0 min-w-0 flex-1 bg-white"
        aria-label="源码"
      >
        <div className="p-3 bg-slate-50 text-xs text-slate-500 truncate">
          {selected || "暂无文件"} · 只读
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          <pre className="overflow-auto p-4 text-sm leading-6">
            <code dangerouslySetInnerHTML={{ __html: source }} />
          </pre>
        )}
      </section>
    </div>
  );
}
