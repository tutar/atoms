import { test, expect } from "@playwright/test";

test("编辑示例、创建和重新打开作品，只有原浏览器能管理", async ({
  page,
  browser,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "午餐投票" }).click();
  const input = page.getByRole("textbox", { name: "描述你的想法" });
  await expect(input).toHaveValue(/餐厅/);
  await input.fill("周五午餐，每人投两票");
  await page.getByRole("button", { name: "创建 Demo" }).click();
  await expect(
    page.getByText("周五午餐，每人投两票", { exact: true }).last(),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/demo\//);
  const item = page.url();
  await page.reload();
  await page.getByRole("button", { name: "重命名" }).click();
  await page.getByRole("textbox", { name: "作品名称" }).fill("本周午餐");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(page.getByRole("heading", { name: "本周午餐" })).toBeVisible();
  await page.getByRole("link", { name: "返回首页" }).click();
  await page.reload();
  await page.getByRole("link", { name: /本周午餐/ }).click();
  await expect(page).toHaveURL(item);
  const visitor = await browser.newPage();
  await visitor.goto(item);
  await expect(visitor.getByText("作品不存在或无权访问")).toBeVisible();
  await visitor.goto("/");
  await expect(visitor.getByText("最近作品")).toBeVisible();
  await expect(visitor.getByText("本周午餐")).toHaveCount(0);
  await visitor.close();
});

test("首次任务未提交时可以从工作台重试", async ({ page }) => {
  await page.route("**/api/demos/*/tasks", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page.goto("/");
  await page.getByLabel("描述你的想法").fill("hello");
  await page.getByRole("button", { name: "创建 Demo" }).click();
  await expect(page.getByRole("button", { name: "开始生成" })).toBeVisible();
});
