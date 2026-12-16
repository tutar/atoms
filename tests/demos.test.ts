import test from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../apps/api/src/app.ts";

test("匿名创建者只能查看和重命名自己的 Demo", async (t) => {
  const app = buildApp({ dbPath: ":memory:" });
  t.after(() => app.close());
  const url = "/api/demos";
  const created = await app.inject({
    url,
    method: "POST",
    payload: { prompt: "团队午餐投票" },
  });
  assert.equal(created.statusCode, 201);
  const cookie = created.cookies[0];
  assert.ok(cookie.httpOnly);
  const owner = { cookies: { [cookie.name]: cookie.value } };
  const demo = created.json();
  assert.equal(demo.prompt, "团队午餐投票");
  const item = url + "/" + demo.id;
  const rename = {
    url: item,
    method: "PATCH",
    payload: { name: "周五午餐" },
  } as const;
  assert.equal((await app.inject(rename)).statusCode, 404);
  assert.equal((await app.inject(item)).statusCode, 404);
  assert.deepEqual((await app.inject(url)).json(), []);
  assert.deepEqual((await app.inject({ ...owner, url: item })).json(), demo);
  assert.equal((await app.inject({ ...owner, ...rename })).statusCode, 200);
  assert.equal(
    (await app.inject({ ...owner, url })).json()[0].name,
    "周五午餐",
  );
});

test("空白需求和空白名称不会覆盖已有作品", async (t) => {
  const app = buildApp({ dbPath: ":memory:" });
  t.after(() => app.close());
  const url = "/api/demos";
  const created = await app.inject({
    url,
    method: "POST",
    payload: { prompt: "周报" },
  });
  const cookie = created.cookies[0];
  const cookies = { [cookie.name]: cookie.value };
  assert.equal(
    (
      await app.inject({
        url,
        cookies,
        method: "POST",
        payload: { prompt: " " },
      })
    ).statusCode,
    400,
  );
  assert.equal(
    (
      await app.inject({
        url: url + "/" + created.json().id,
        cookies,
        method: "PATCH",
        payload: { name: " " },
      })
    ).statusCode,
    400,
  );
  assert.deepEqual((await app.inject({ url, cookies })).json(), [
    created.json(),
  ]);
});
