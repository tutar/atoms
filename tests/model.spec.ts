import { test, expect } from "@playwright/test";
import { cleanupFixtures, createFixtureDemo } from "./fixture";
test.skip(
  !process.env.TEST_URL ||
    process.env.ATOMS_FIXTURES !== "1" ||
    process.env.RUNTIME_CALL_BUDGET !== "1",
  "需要单次额度的模拟上游",
);
test.afterEach(cleanupFixtures);
test("分享页使用各自的模型额度，重建后不重置", async ({ page, browser }) => {
  const visitor = await browser.newPage();
  const frame = visitor.frameLocator("iframe");
  for (const prompt of ["建议一", "建议二"]) {
    const id = await createFixtureDemo(page, prompt);
    const path = "/api/demos/" + id;
    expect(
      (
        await page.request.post(path + "/fixture", {
          data: { fixture: "model" },
        })
      ).ok(),
    ).toBeTruthy();
    await visitor.goto("/share/" + id + "/");
    const button = frame.getByRole("button", { name: "午餐建议" });
    const response = visitor.waitForResponse((r) =>
      r.url().endsWith("/suggest"),
    );
    await button.click();
    expect(await (await response).text()).toBe("今天吃面");
    const file = await page.request.get(path + "/files?path=server.mjs");
    expect(file.ok()).toBeTruthy();
    expect(await file.text()).not.toContain("mock-platform-key");
    await expect(frame.getByText("今天吃面")).toBeVisible();
    expect((await page.request.post(path + "/restart")).ok()).toBeTruthy();
    await visitor.reload();
    await button.click();
    await expect(frame.getByText("模型额度已耗尽")).toBeVisible();
    expect((await visitor.request.get(path + "/usage")).status()).toBe(404);
    expect(await (await page.request.get(path + "/usage")).json()).toEqual({
      runtime: { calls: 1, inputTokens: 12, outputTokens: 4 },
      development: { calls: 0, inputTokens: 0, outputTokens: 0 },
    });
  }
  await visitor.close();
});
