import { cleanupFixtures, createFixtureDemo } from "./fixture";
import { test, expect, type Page } from "@playwright/test";
test.afterEach(cleanupFixtures);
test.skip(
  process.env.ATOMS_FIXTURES !== "1" || !process.env.TEST_URL,
  "需要启用 ATOMS_FIXTURES 的 Compose 环境",
);
async function openFixture(page: Page, fixture: string) {
  await page.request.get("/api/demos");
  const id = await createFixtureDemo(page, "固定示例");
  const response = await page.request.post("/api/demos/" + id + "/fixture", {
    data: { fixture },
  });
  expect(response.status()).toBe(fixture === "broken" ? 502 : 200);
  await page.goto("/demo/" + id);
  return page.frameLocator("iframe");
}
test("预览无数据库页面", async ({ page }) => {
  const frame = await openFixture(page, "static");
  await expect(page.getByText("已就绪")).toBeVisible();
  await frame.getByRole("button", { name: "点亮" }).click();
  await expect(frame.getByText("已点亮")).toBeVisible();
  const split = page.getByRole("separator");
  const before = (await split.boundingBox())!;
  await split.hover();
  await page.mouse.down();
  await page.mouse.move(before.x + 90, 300);
  await page.mouse.up();
  expect((await split.boundingBox())!.x).toBeGreaterThan(before.x + 60);
  await page.getByRole("button", { name: "手机" }).click();
  await expect(page.locator("iframe")).toHaveCSS("width", "390px");
  await page.getByRole("button", { name: "刷新" }).click();
  await expect(frame.getByText("点亮", { exact: true })).toBeVisible();
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "独立打开" }).click();
  await expect(
    (await popup).frameLocator("iframe").getByText("点亮"),
  ).toBeVisible();
});
test("SQLite 计数跨进程启动保留", async ({ page }) => {
  const frame = await openFixture(page, "counter");
  await frame.getByRole("button", { name: "加一" }).click();
  await expect(frame.getByText("计数 1")).toBeVisible();
  const response = await page.request.post(
    "/api" +
      new URL(page.url()).pathname.replace("/demo/", "/demos/") +
      "/fixture",
    { data: { fixture: "counter" } },
  );
  expect(response.ok()).toBeTruthy();
  await page.reload();
  await expect(frame.getByText("计数 1")).toBeVisible();
});
test("未通过就绪检查时显示失败", async ({ page }) => {
  await openFixture(page, "broken");
  await expect(page.getByRole("region", { name: "开发会话" })).toContainText(
    "此 Demo 未能启动",
  );
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("iframe")).toHaveCount(0);
  const restarted = page.waitForResponse((r) => r.url().endsWith("/restart"));
  await page.getByRole("button", { name: "重启运行环境" }).click();
  expect((await restarted).ok()).toBe(false);
  await expect(
    page.getByRole("button", { name: "重启运行环境" }),
  ).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("此 Demo 未能启动")).toHaveCount(1);
});
