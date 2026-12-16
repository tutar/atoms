import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { buildApp } from "../apps/api/src/app.ts";

test("分享访问和读取源码刷新空闲时间，满 30 分钟后停止", async (t) => {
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
  assert.equal(
    (await app.inject({ url: url + "/files?path=index.html", cookies }))
      .statusCode,
    200,
  );
  t.mock.timers.tick(29 * minute);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(await status(), "ready");
  t.mock.timers.tick(minute);
  await t.waitFor(async () => assert.equal(await status(), "stopped"), {
    timeout: 500,
  });
  await app.inject({ url: url + "/files?path=index.html", cookies });
  assert.equal(await status(), "ready");
});

test("启动中重启且检查暂不可用，分享访问能重新唤醒", async (t) => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const dir = mkdtempSync("/tmp/atoms-restart-");
  const dbPath = dir + "/test.db";
  t.after(() => rmSync(dir, { recursive: true }));
  let entered!: () => void;
  const enteredPromise = new Promise<void>((resolve) => (entered = resolve));
  let first = true;
  let recovering = false;
  const server = createServer((req, res) => {
    if (req.url?.endsWith("/ensure") && first) {
      first = false;
      entered();
      return;
    }
    if (req.url?.endsWith("/inspect")) res.statusCode = 502;
    if (recovering && req.url?.endsWith("/ensure")) {
      res.statusCode = 502;
      recovering = false;
    }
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
    server.closeAllConnections();
    server.close();
  });
  process.env.MANAGER_URL = "http://127.0.0.1:" + port;
  process.env.ATOMS_FIXTURES = "1";
  const original = buildApp({ dbPath });
  const demo = await original.inject({
    method: "POST",
    url: "/api/demos",
    payload: { prompt: "示例" },
  });
  const id = demo.json().id;
  const launch = original
    .inject({
      method: "POST",
      url: "/api/demos/" + id + "/fixture",
      cookies: { atoms: demo.cookies[0].value },
      payload: { fixture: "static" },
    })
    .then(() => original.close());
  await enteredPromise;
  const app = buildApp({ dbPath });
  t.after(() => app.close());
  recovering = true;
  assert.ok((await app.inject("/runtime/" + id + "/")).statusCode >= 500);
  assert.equal((await app.inject("/runtime/" + id + "/")).statusCode, 200);
  const restarted = buildApp({ dbPath });
  t.after(() => restarted.close());
  assert.equal(
    (await restarted.inject("/runtime/" + id + "/")).statusCode,
    200,
  );
  server.closeAllConnections();
  await launch;
});
