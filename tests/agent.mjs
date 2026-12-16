// Only run against tests/compose.agent.yaml with a simulated upstream.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
let cookie = "";
async function api(path, payload, status = 200) {
  const r = await fetch(
    "http://127.0.0.1:" + (process.env.PORT ?? 8305) + path,
    {
      method: payload ? "POST" : "GET",
      headers: {
        cookie,
        ...(payload && { "content-type": "application/json" }),
      },
      body: JSON.stringify(payload),
    },
  );
  cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  const data = await r.text();
  assert.equal(r.status, status, data);
  return r.headers.get("content-type")?.includes("application/json")
    ? JSON.parse(data)
    : data;
}
const { id } = await api("/api/demos", { prompt: "hello" }, 201);
const url = "/api/demos/" + id + "/tasks";
async function until(status) {
  for (let i = 0; i < 160; i++) {
    const latest = (await api(url)).at(-1);
    if (latest.status === status) return latest;
    assert.notEqual(latest.status, "failed", JSON.stringify(latest));
    await delay(250);
  }
  assert.fail("Timeout waiting for " + status);
}
if (process.env.TASK_TOKEN_BUDGET === "1000") {
  await api(url, { prompt: "TEST_RENDER" }, 202);
  const fixed = await until("succeeded");
  assert.equal(fixed.repairs, 2);
  assert.equal(await api("/runtime/" + id + "/"), "Fixed");
  await api(url, { prompt: "TEST_BUDGET" }, 202);
  const exhausted = await until("failed");
  assert.match(exhausted.reason, /Token/);
  assert.equal(exhausted.repairs, 0);
  console.log("Repair and token budget passed");
} else {
  const task = await api(url, { prompt: "hello" }, 202);
  await api(url, { prompt: "duplicate" }, 409);
  assert.equal(
    (await until("waiting_input")).question.questions[0].question,
    "Which color?",
  );
  await api("/api/tasks/" + task.id + "/answer", { answers: [["Blue"]] });
  const done = await until("succeeded");
  assert.ok(done.inputTokens >= 30 && done.outputTokens >= 15);
  assert.equal(await api("/runtime/" + id + "/"), "Hello Blue");
  await api("/api/demos/" + id + "/restart", {}, 204);
  assert.equal(await api("/runtime/" + id + "/"), "Hello Blue");
  await api(url, { prompt: "green" }, 202);
  await until("succeeded");
  assert.equal(await api("/runtime/" + id + "/"), "Hello Green");
  const third = await api(url, { prompt: "pause" }, 202);
  await api("/api/demos/" + id + "/stop", {}, 409);
  await until("waiting_input");
  await api("/api/tasks/" + third.id + "/cancel", {});
  await until("cancelled");
  assert.equal(await api("/runtime/" + id + "/"), "Hello Green");
  console.log("Generation, clarification, modification, cancellation passed");
}

const delayed = (await api("/api/demos", { prompt: "delay" }, 201)).id;
const path = "/api/demos/" + delayed;
const building = await api(path + "/tasks", { prompt: "TEST_DELAY" }, 202);
for (let i = 0; i < 120 && (await api(path)).status !== "starting"; i++)
  await delay(200);
await delay(1000);
assert.equal((await api(path)).status, "starting");
const before = Date.now();
await api("/api/tasks/" + building.id + "/cancel", {});
await api(path + "/stop", {}, 204);
assert.ok(Date.now() - before < 15000);
assert.equal((await api(path)).status, "stopped");
