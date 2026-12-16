import { cleanupFixtures, createFixtureDemo } from "./fixture";
import { test, expect, firefox, type Page } from "@playwright/test";
test.afterEach(cleanupFixtures);
test.skip(
  process.env.ATOMS_FIXTURES !== "1" || !process.env.TEST_URL,
  "需要示例环境",
);
async function voting(page: Page) {
  const id = await createFixtureDemo(page, "午餐投票");
  expect(
    (
      await page.request.post("/api/demos/" + id + "/fixture", {
        data: { fixture: "voting" },
      })
    ).ok(),
  ).toBeTruthy();
  await page.goto("/demo/" + id);
  return id;
}
test("Firefox 体验者投票后创建者刷新预览可见", async ({ page }) => {
  const id = await voting(page);
  const link = page.getByRole("link", { name: "分享链接" });
  await expect(link).toHaveAttribute("href", "/share/" + id + "/");
  const browser = await firefox.launch();
  try {
    const visitor = await browser.newPage({ baseURL: process.env.TEST_URL });
    await visitor.goto((await link.getAttribute("href"))!);
    const frame = visitor.frameLocator("iframe");
    await frame.getByRole("button", { name: "投给面馆" }).click();
    await expect(frame.getByText("面馆 1 票")).toBeVisible();
    await page.reload();
    await expect(
      page.frameLocator("iframe").getByText("面馆 1 票"),
    ).toBeVisible();
    expect(
      (
        await visitor.request.patch("/api/demos/" + id, {
          data: { name: "修改" },
        })
      ).status(),
    ).toBe(404);
  } finally {
    await browser.close();
  }
});
test("预览和分享中的 Demo 只能读取自己的业务响应", async ({ page }) => {
  const other = await voting(page);
  const id = await voting(page);
  for (const path of [
    "/demo/" + id,
    "/share/" + id + "/",
    "/runtime/" + id + "/",
  ]) {
    await page.goto(path);
    const direct = path.startsWith("/runtime/");
    const heading = (direct ? page : page.frameLocator("iframe")).getByRole(
      "heading",
    );
    await expect(heading).toHaveText("午餐投票");
    const readable = await heading.evaluate(async (_, other) => {
      const checks = [
        async () =>
          parent === window ? localStorage.length : parent.document.title,
        async () => localStorage.length,
        async () => document.cookie,
        async () =>
          (await fetch("/api/demos", { credentials: "include" })).text(),
        async () => (await fetch("/runtime/" + other + "/votes")).text(),
        async () => (await fetch("./votes")).text(),
      ];
      return Promise.all(
        checks.map(async (check) => {
          try {
            await check();
            return true;
          } catch {
            return false;
          }
        }),
      );
    }, other);
    expect(readable).toEqual([false, false, false, false, false, true]);
  }
});
