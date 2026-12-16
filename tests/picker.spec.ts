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
  await expect(img).toBeVisible();
  await click("放大截图");
  await expect(page.getByRole("dialog")).toBeVisible();
  await click("关闭预览");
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
  await click("发送");
  await expect(img).toHaveCount(0);
  await expect(page.getByText("收到图片和元素")).toBeVisible({
    timeout: 18000,
  });
  await expect(page.getByText("已完成", { exact: true })).toBeVisible({
    timeout: 10000,
  });
});
