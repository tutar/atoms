import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../apps/api/src/app.ts";

test("仅创建者按 Last-Event-ID 补齐脱敏事件", async (t) => {
  const app = buildApp({ dbPath: ":memory:" });
  const base = await app.listen({ port: 0, host: "127.0.0.1" });
  t.after(() => app.close());
  const payload = { prompt: "Bearer sample-secret" };
  const res = await app.inject({ method: "POST", url: "/api/demos", payload });
  const cookie = "atoms=" + res.cookies[0].value;
  const path = "/api/demos/" + res.json().id;
  await app.inject({
    method: "POST",
    url: path + "/tasks",
    headers: { cookie },
    payload,
  });
  for (const endpoint of ["/events", "/files"])
    assert.equal((await app.inject(path + endpoint)).statusCode, 404);
  async function read(cursor: number) {
    const res = await fetch(base + path + "/events", {
      headers: { cookie, "Last-Event-ID": String(cursor) },
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(res.status, 200);
    let data = "";
    for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
      data += chunk;
      if (data.includes("\n\n")) break;
    }
    assert.doesNotMatch(data, /sample-secret/);
    const first = JSON.parse(data.match(/^data: (.+)$/m)![1]);
    assert.ok(data.startsWith("id: " + first.seq + "\n"));
    return first;
  }
  const initial = await read(0);
  assert.equal(initial.type, "message");
  const next = await read(initial.seq);
  assert.ok(next.seq > initial.seq);
  assert.equal(next.type, "phase");
});

test("只允许创建者浏览工作空间 app 下的源码", async (t) => {
  const app = buildApp({ dbPath: ":memory:" });
  t.after(() => app.close());
  const res = await app.inject({
    method: "POST",
    url: "/api/demos",
    payload: { prompt: "hello" },
  });
  const cookies = { atoms: res.cookies[0].value };
  const url = "/api/demos/" + res.json().id + "/files?path=../data/votes.db";
  assert.equal((await app.inject(url)).statusCode, 404);
  assert.equal((await app.inject({ url, cookies })).statusCode, 400);
});
