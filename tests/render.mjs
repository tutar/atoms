import assert from "node:assert/strict";
import { createServer } from "node:http";
import { check } from "../apps/verifier/render.mjs";

const pages = {
  canvas: "<canvas></canvas>",
  svg: "<svg></svg>",
  drawn:
    '<canvas id="c"></canvas><script>c.getContext("2d").fillRect(0,0,10,10)</script>',
  shape: '<svg><rect width="20" height="10"/></svg>',
  blank: "<div hidden>Invisible</div><script>void 0</script>",
  error: '<p>Visible</p><script>throw Error("secret")</script>',
  rejected: '<p>Visible</p><script>Promise.reject("secret")</script>',
  ready:
    '<script>setTimeout(()=>document.body.textContent="Hello",100)</script>',
};
const server = createServer((req, res) => {
  res.writeHead(200, {
    "Content-Type": "text/html",
    "Content-Security-Policy": "sandbox allow-scripts allow-forms",
  });
  res.end(pages[req.url.split("/")[2]]);
}).listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
try {
  const base = "http://127.0.0.1:" + server.address().port;
  for (const [id, result] of Object.entries({
    canvas: "blank",
    svg: "blank",
    drawn: "ok",
    shape: "ok",
    blank: "blank",
    error: "exception",
    rejected: "exception",
    ready: "ok",
  })) {
    assert.equal(await check(base, id), result, id);
  }
} finally {
  server.close();
}
