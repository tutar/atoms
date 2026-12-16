import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../apps/api/src/app.ts";

test("开发任务按归属提交，幂等重试不启动第二个任务", async (t) => {
  const app = buildApp({ dbPath: ":memory:" });
  t.after(() => app.close());
  const payload = { prompt: "计算器", requestId: "first" };
  const result = await app.inject({
    method: "POST",
    url: "/api/demos",
    payload,
  });
  const cookies = { atoms: result.cookies[0].value };
  const url = "/api/demos/" + result.json().id + "/tasks";
  const request = { method: "POST", url, payload } as const;
  assert.equal((await app.inject(request)).statusCode, 404);
  const task = await app.inject({ ...request, cookies });
  assert.equal(task.statusCode, 202);
  assert.equal(
    (await app.inject({ ...request, cookies })).json().id,
    task.json().id,
  );
  assert.equal((await app.inject({ url, cookies })).json().length, 1);
  assert.equal((await app.inject(url)).statusCode, 404);
});
