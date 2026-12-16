import { test, expect } from "@playwright/test";
import { createFixtureDemo, cleanupFixtures } from "./fixture";
test.afterEach(cleanupFixtures);
test("工作台选择元素和截图后随追加需求送达模型", async ({ page }) => {
  test.skip(
    process.env.TEST_MOCK_AGENT !== "1" ||
      !process.env.TEST_URL ||
      process.env.ATOMS_FIXTURES !== "1",
  );
  test.setTimeout(60000);
  const id = await createFixtureDemo(page, "午餐");
  const response = await page.request.post("/api/demos/" + id + "/fixture", {
    data: { fixture: "voting" },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto("/demo/" + id);
  const click = (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  const frame = page.frameLocator("iframe");
  const target = frame.getByRole("button", { name: "投给面馆" });
  await expect(target).toBeVisible();
  await click("选择元素");
  const pos = (await target.boundingBox())!;
  await page.mouse.move(pos.x + 5, pos.y + 5);
  await expect(
    page.getByRole("status").filter({ hasText: "投给面馆" }),
  ).toBeVisible();
  await page.mouse.click(pos.x + 5, pos.y + 5);
  await expect(
    page.getByRole("button", { name: /移除button.*投给面馆/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /移除button.*投给面馆/ }).click();
  await click("选择元素");
  await page.mouse.click(pos.x + 5, pos.y + 5);
  await expect(
    page.getByRole("button", { name: /移除button.*投给面馆/ }),
  ).toBeVisible();
  await expect(frame.locator("output")).toBeEmpty();
  await click("区域截图");
  await page.keyboard.press("Escape");
  await click("区域截图");
  const view = (await page.locator("iframe").boundingBox())!;
  await page.mouse.move(view.x + 260, view.y + 140);
  await page.mouse.down();
  await page.mouse.move(view.x + 2, view.y + 2);
  await page.mouse.up();
  const img = page.getByAltText("截图预览");
  const canvas = page.getByLabel("截图标注画布");
  await expect(canvas).toBeVisible();
  await expect(img).toHaveCount(0);
  const bounds = (await canvas.boundingBox())!;
  const mark = async (name: string, row: number) => {
    await click(name);
    const y = bounds.y + bounds.height * row;
    await page.mouse.move(bounds.x + bounds.width * 0.1, y);
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width * 0.4,
      y + bounds.height * 0.15,
      { steps: 5 },
    );
    await page.mouse.up();
  };
  await mark("箭头", 0.1);
  await mark("矩形", 0.3);
  await mark("圆圈", 0.5);
  await click("蓝色");
  await mark("画笔", 0.7);
  await click("文字");
  await canvas.click({
    position: { x: bounds.width * 0.55, y: bounds.height * 0.5 },
  });
  const input = page.getByLabel("标注文字");
  await input.fill("移到右边");
  await input.press("Enter");
  const snapshot = () =>
    canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const marked = await snapshot();
  await click("撤销");
  expect(await snapshot()).not.toEqual(marked);
  await click("重做");
  await expect.poll(snapshot).toEqual(marked);
  await click("完成");
  await expect(img).toBeVisible();
  const original = await img.getAttribute("src");
  await click("编辑截图");
  await expect.poll(snapshot).toEqual(marked);
  await click("撤销");
  await click("取消");
  await expect(img).toHaveAttribute("src", original!);
  await click("编辑截图");
  await click("撤销");
  await click("完成");
  await expect(img).not.toHaveAttribute("src", original!);
  const pixels = await img.evaluate((image: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    return new Set(ctx.getImageData(0, 0, canvas.width, canvas.height).data)
      .size;
  });
  expect(pixels).toBeGreaterThan(30);
  await page.getByLabel("追加需求").fill("TEST_INSPECT");
  const sent = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/tasks"),
  );
  const edited = await img.getAttribute("src");
  await click("发送");
  expect((await sent).postDataJSON().screenshot).toBe(edited);
  await expect(img).toHaveCount(0);
  await expect(page.getByText("收到图片和元素")).toBeVisible({
    timeout: 18000,
  });
  await expect(page.getByText("已完成", { exact: true })).toBeVisible({
    timeout: 10000,
  });
});
