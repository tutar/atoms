import type { Demo } from "@atoms/shared";
export default function Workbench({ demo }: { demo: Demo }) {
  return (
    <main className="max-w-3xl mx-auto p-8">
      <h2 className="text-sm text-slate-500 mb-3">初始需求</h2>
      <p className="rounded-xl p-5 bg-violet-50 whitespace-pre-wrap wrap-anywhere">
        {demo.prompt}
      </p>
    </main>
  );
}
