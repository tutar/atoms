import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { buildApp } from "../apps/api/src/app.ts";
import type { TaskServices } from "../apps/api/src/tasks.ts";

async function start(t: TestContext, services: TaskServices) {
  const app = buildApp({ dbPath: ":memory:", services });
  t.after(() => app.close());
  const payload = { prompt: "计算器" };
  const demo = await app.inject({ method: "POST", url: "/api/demos", payload });
  const cookies = { atoms: demo.cookies[0].value };
  const url = "/api/demos/" + demo.json().id + "/tasks";
  const { id } = (
    await app.inject({ method: "POST", url, cookies, payload })
  ).json();
  return {
    next: () => app.inject({ method: "POST", url, cookies, payload }),
    latest: async () => (await app.inject({ url, cookies })).json()[0],
    answer: () =>
      app.inject({
        method: "POST",
        url: "/api/tasks/" + id + "/answer",
        cookies,
        payload: { answers: [["蓝色"]] },
      }),
    cancel: () =>
      app.inject({
        method: "POST",
        url: "/api/tasks/" + id + "/cancel",
        cookies,
        payload: {},
      }),
  };
}

test("启动和首次渲染错误反馈后最多修复两次", async (t) => {
  const errors = ["启动失败", "白屏", "首次渲染异常"];
  const prompts: string[] = [];
  const task = await start(t, {
    develop: async (_, __, text) => {
      prompts.push(text);
    },
    verify: async () => errors.shift(),
  });
  const result = await task.latest();
  assert.equal(result.status, "failed");
  assert.equal(result.repairs, 2);
  assert.match(result.reason, /首次渲染异常/);
  assert.match(prompts[1], /启动失败/);
  assert.match(prompts[2], /白屏/);
  assert.equal(prompts.length, 3);
});

test("等待澄清暂停计时，自动修复沿用十分钟总时限", async (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1 });
  const task = await start(t, {
    develop: async (_, __, prompt, control) => {
      if (prompt !== "计算器") return new Promise<void>(() => {});
      t.mock.timers.tick(590000);
      await new Promise<void>((resolve) =>
        control.question(
          {
            id: "q",
            sessionID: "s",
            questions: [{ question: "颜色", header: "配色", options: [] }],
          },
          async () => resolve(),
        ),
      );
    },
    verify: async () => "白屏",
  });
  t.mock.timers.tick(700000);
  assert.equal((await task.latest()).status, "waiting_input");
  await task.answer();
  t.mock.timers.tick(9999);
  assert.equal((await task.latest()).status, "repairing");
  t.mock.timers.tick(1);
  const result = await task.latest();
  assert.equal(result.status, "timed_out");
  assert.equal(result.elapsedMs, 600000);
  assert.equal(result.repairs, 1);
});

test("验证期间取消，忽略迟到的失败结果", async (t) => {
  let resolve!: (result: string) => void;
  const promise = new Promise<string>((done) => (resolve = done));
  const task = await start(t, {
    develop: async () => {},
    verify: async () => promise,
  });
  assert.equal((await task.latest()).status, "verifying");
  await task.cancel();
  resolve("白屏");
  const result = await task.latest();
  assert.equal(result.status, "cancelled");
  assert.equal(result.repairs, 0);
  assert.ok(result.reason);
});

test("澄清提交失败时保留问题，允许重试", async (t) => {
  let fail = true;
  const task = await start(t, {
    develop: async (_, __, ___, control) =>
      new Promise<void>((resolve) =>
        control.question(
          {
            id: "q",
            sessionID: "s",
            questions: [{ question: "颜色", header: "配色", options: [] }],
          },
          async () => {
            if (fail) {
              fail = false;
              throw Error();
            }
            resolve();
          },
        ),
      ),
    verify: async () => undefined,
  });
  assert.ok((await task.answer()).statusCode >= 500);
  assert.equal((await task.latest()).status, "waiting_input");
  assert.equal((await task.answer()).statusCode, 200);
  assert.equal((await task.latest()).status, "succeeded");
});

test("取消等待旧执行退出后才允许下一轮", async (t) => {
  let stopped!: () => void;
  const stoppedPromise = new Promise<void>((resolve) => (stopped = resolve));
  let requested!: () => void;
  const requestedPromise = new Promise<void>(
    (resolve) => (requested = resolve),
  );
  const task = await start(t, {
    develop: async (_, __, ___, controls) => {
      controls.stop = async () => {
        requested();
        await stoppedPromise;
      };
      await new Promise<void>(() => {});
    },
    verify: async () => undefined,
  });
  const cancelling = task.cancel().then((r) => r.statusCode);
  await requestedPromise;
  assert.equal((await task.next()).statusCode, 409);
  stopped();
  assert.equal(await cancelling, 200);
  assert.equal((await task.next()).statusCode, 202);
});
