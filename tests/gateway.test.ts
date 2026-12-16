import test from "node:test";
import assert from "node:assert/strict";
import { completionURL } from "../apps/api/src/gateway.ts";

test("上游根地址默认使用 v1，显式路径保留", () => {
  for (const base of [
    "https://example.org",
    "https://example.org/",
    "https://example.org/v1/",
  ])
    assert.equal(
      completionURL(base),
      "https://example.org/v1/chat/completions",
    );
  assert.equal(
    completionURL("https://example.org/api/v3"),
    "https://example.org/api/v3/chat/completions",
  );
});
