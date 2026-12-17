import { test, expect, type Page } from "@playwright/test";

async function openDemo(page: Page, task?: string, wakeError = false) {
  const demo = {
    id: "demo-test",
    name: "午餐投票",
    prompt: "开发午餐投票",
    status: "failed",
    updatedAt: 1,
  };
  await page.route("**/api/demos/demo-test**", (route) => {
    const action = new URL(route.request().url()).pathname.split("/").at(-1);
    if (action === "events")
      return route.fulfill({
        contentType: "text/event-stream",
        body: task
          ? [
              { role: "user", text: demo.prompt },
              {
                text: "启动失败，请检查 atoms.json、构建命令、服务监听地址、端口和就绪路径。",
              },
            ]
              .map(
                (content, i) =>
                  "data: " +
                  JSON.stringify({
                    seq: i + 1,
                    type: i ? "error" : "message",
                    taskId: "one",
                    content,
                  }) +
                  "\n\n",
              )
              .join("")
          : ": connected\n\n",
      });
    if (action === "tasks")
      return route.fulfill({
        json: task
          ? [
              {
                id: "one",
                prompt: demo.prompt,
                status: task,
                repairs: 1,
                calls: 2,
                inputTokens: 10,
                outputTokens: 5,
              },
            ]
          : [],
      });
    if (action === "wake" && wakeError)
      return route.fulfill({
        status: 500,
        json: { message: "应用未通过 HTTP 就绪检查" },
      });
    return route.fulfill({ json: demo });
  });
  await page.goto("/demo/demo-test");
  await expect(page.getByRole("region", { name: "开发会话" })).toBeVisible();
}

test("Demo 启动失败只在开发会话提示，预览保留占位", async ({ page }) => {
  await openDemo(page);
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 1000 });
  await expect(page.getByText("暂时无法预览此 Demo")).toBeVisible();
  await expect(page.getByRole("region", { name: "开发会话" })).toContainText(
    "此 Demo 未能启动",
  );
});

test("自动修复期间展示进度，不提前宣告失败", async ({ page }) => {
  await openDemo(page, "repairing");
  await expect(page.getByText("修复中", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 1000 });
  await expect(
    page.getByText("正在修复此 Demo，修复后将自动更新预览"),
  ).toBeVisible();
  await expect(page.getByText("此 Demo 未能启动")).toHaveCount(0);
  await expect(page.getByText(/启动失败，请检查/)).toBeHidden();
  await page.getByText("Demo 启动检查记录").first().click();
  await expect(page.getByText(/启动失败，请检查/).first()).toBeVisible();
});
test("唤醒失败不在页面顶部重复报告启动错误", async ({ page }) => {
  await openDemo(page, undefined, true);
  await expect(page.getByRole("alert")).toHaveCount(0, { timeout: 1000 });
  await expect(page.getByText("此 Demo 未能启动")).toBeVisible();
});

test("最终失败后可填写修复草稿，不覆盖已有输入或自动发送", async ({ page }) => {
  let sent = false;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/tasks"))
      sent = true;
  });
  await openDemo(page, "failed");
  await page.getByRole("button", { name: "填写修复请求" }).click();
  const input = page.getByLabel("追加需求");
  await expect(input).toHaveValue(/修复此 Demo/);
  await input.fill("保留我的文字");
  await page.getByRole("button", { name: "继续编辑需求" }).click();
  await expect(input).toHaveValue("保留我的文字");
  expect(sent).toBe(false);
});

test("重启遇到容量限制时仍提示用户", async ({ page }) => {
  await openDemo(page);
  await page.route("**/demo-test/restart", (route) =>
    route.fulfill({
      status: 503,
      json: { message: "运行容量已满，请先停止其他作品" },
    }),
  );
  await page.getByRole("button", { name: "重启运行环境" }).click();
  await expect(page.getByRole("alert")).toContainText("运行容量已满");
});
