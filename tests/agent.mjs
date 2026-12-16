// Only run against tests/compose.agent.yaml with a simulated upstream.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
let cookie = "";
async function api(path, payload, status = 200) {
  const r = await fetch("http://127.0.0.1:8305" + path, {
    method: payload ? "POST" : "GET",
    headers: { cookie, ...(payload && { "content-type": "application/json" }) },
    body: JSON.stringify(payload),
  });
  cookie = r.headers.get("set-cookie")?.split(";")[0] ?? cookie;
  const data = await r.text();
  assert.equal(r.status, status, data);
  return r.headers.get("content-type")?.includes("application/json")
    ? JSON.parse(data)
    : data;
}
const { id } = await api("/api/demos", { prompt: "hello" }, 201);
const url = "/api/demos/" + id + "/tasks";
const task = await api(url, { prompt: "hello" }, 202);
await api(url, { prompt: "duplicate" }, 409);
async function until(status) {
  for (let i = 0; i < 160; i++) {
    const latest = (await api(url)).at(-1);
    if (latest.status === status) return latest;
    assert.notEqual(latest.status, "failed", JSON.stringify(latest));
    await delay(250);
  }
  assert.fail("Timeout waiting for " + status);
}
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
