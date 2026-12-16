import { test, expect } from "@playwright/test";
test("从首页生成、回答、查看源码和工具记录、追加修改并停止", async ({
  page,
}) => {
  test.skip(
    process.env.TEST_MOCK_AGENT !== "1",
    "需使用独立的模拟模型 Compose 环境",
  );
  test.setTimeout(90000);
  await page.goto("/");
  await page.getByLabel("描述你的想法").fill("hello");
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("创建 Demo");
  await expect(page.getByText(/仅支持预装依赖和平台模型/)).toBeVisible();
  await expect(page.getByText("Which color?").last()).toBeVisible({
    timeout: 20000,
  });
  await click("Blue");
  await click("提交回答");
  const preview = page
    .frameLocator('iframe[title="Demo 预览"]')
    .locator("body");
  await expect(preview).toContainText("Hello Blue", { timeout: 20000 });
  await expect(page.getByText("已完成", { exact: true })).toHaveCount(1, {
    timeout: 15000,
  });
  await expect(page.getByText(/输入 [1-9].*输出 [1-9]/)).toBeVisible();
  await click("代码");
  await click("index.html");
  const source = page.getByRole("region", { name: "源码" });
  await expect(source).toContainText("Hello Blue");
  await click("atoms.json");
  await expect(source.locator("span").first()).toBeVisible();
  await click("index.html");
  await page.getByLabel("追加需求").fill("green");
  await click("发送");
  await expect(source).toContainText("Hello Green", { timeout: 20000 });
  await click("Terminal");
  const terminal = page.getByRole("log");
  await expect(terminal).toContainText("cat index.html");
  await expect(terminal).toContainText("Hello Green");
  await expect(terminal).toContainText("[已隐藏]");
  await expect(terminal).not.toContainText("mock-secret");
  await expect(terminal.getByRole("textbox")).toHaveCount(0);
  await click("预览");
  await expect(preview).toContainText("Hello Green", { timeout: 20000 });
  await expect(page.getByText("已完成", { exact: true })).toHaveCount(2, {
    timeout: 15000,
  });
  // Disconnect after the first event and let the browser resume the real stream.
  let disconnected = false;
  let resumed = false;
  await page.route("**/api/demos/*/events", async (route) => {
    if (disconnected) {
      resumed = true;
      return route.continue();
    }
    const res = await fetch(route.request().url(), {
      headers: { cookie: (await route.request().headerValue("cookie"))! },
      signal: AbortSignal.timeout(5000),
    });
    let data = "";
    for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
      data += chunk;
      if (data.includes("\n\n")) break;
    }
    disconnected = true;
    await route.fulfill({
      contentType: "text/event-stream",
      body: data.split("\n\n")[0] + "\n\nretry: 150\n\n",
    });
  });
  await page.reload();
  await expect.poll(() => resumed).toBe(true);
  await page
    .getByText(/工具记录/)
    .last()
    .click();
  await expect(page.getByText(/^cat index.html/)).toHaveCount(1);
  await page.getByLabel("追加需求").fill("pause");
  await click("发送");
  await expect(page.getByRole("button", { name: "Blue" })).toBeVisible({
    timeout: 20000,
  });
  await click("停止生成");
  await expect(page.getByText("已取消")).toBeVisible();
});
