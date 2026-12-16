import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const load = createRequire(import.meta.url);
const renderer = readFileSync(
  load.resolve("html-to-image/dist/html-to-image.js"),
  "utf8",
);
const bridge = readFileSync(
  new URL("./preview-bridge.js", import.meta.url),
  "utf8",
);
const script = `<script>(()=>{if(window.name!=="atoms-workbench")return;
const exports={},module={exports};
${renderer}
${bridge}
})();</script>`;

export function instrument(html: Buffer) {
  const source = html.toString("utf8");
  const end = source.toLowerCase().lastIndexOf("</body");
  return end < 0
    ? source + script
    : source.slice(0, end) + script + source.slice(end);
}
