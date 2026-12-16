import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { buildApp } from "../apps/api/src/app.ts";

test("分享访问刷新空闲时间，满 30 分钟后停止", async (t) => {
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        host: "127.0.0.1",
        containerId: "demo",
        port,
        healthPath: "/",
      }),
    );
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as { port: number };
  t.after(() => {
    server.close();
  });
  process.env.MANAGER_URL = "http://127.0.0.1:" + port;
  process.env.ATOMS_FIXTURES = "1";
  const minute = 60_000;
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  const app = buildApp({ dbPath: ":memory:" });
  t.after(() => app.close());
  const created = await app.inject({
    method: "POST",
    url: "/api/demos",
    payload: { prompt: "示例" },
  });
  const cookies = { atoms: created.cookies[0].value };
  const id = created.json().id;
  const url = "/api/demos/" + id;
  const status = async () => (await app.inject({ url, cookies })).json().status;
  await app.inject({
    method: "POST",
    url: url + "/fixture",
    cookies,
    payload: { fixture: "static" },
  });
  t.mock.timers.tick(29 * minute);
  assert.equal((await app.inject("/runtime/" + id + "/")).statusCode, 200);
  t.mock.timers.tick(29 * minute);
  assert.equal(await status(), "ready");
  t.mock.timers.tick(minute);
  await t.waitFor(async () => assert.equal(await status(), "stopped"), {
    timeout: 500,
  });
});
