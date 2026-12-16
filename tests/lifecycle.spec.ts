import { test, expect } from "@playwright/test";
test.skip(
  process.env.ATOMS_FIXTURES !== "1" || !process.env.TEST_URL,
  "需要 Compose 固定示例",
);
test("停止后分享访问唤醒，重建保留计数，确认删除使链接失效", async ({
  page,
  browser,
}) => {
  const { request } = page;
  const { id } = await (
    await request.post("/api/demos", { data: { prompt: "计数器" } })
  ).json();
  const path = "/api/demos/" + id;
  expect(
    (
      await request.post(path + "/fixture", { data: { fixture: "counter" } })
    ).ok(),
  ).toBeTruthy();
  const visitor = await browser.newPage();
  const frame = visitor.frameLocator("iframe");
  await visitor.goto("/share/" + id + "/");
  await frame.getByRole("button", { name: "加一" }).click();
  await expect(frame.getByText("计数 1")).toBeVisible();
  expect((await visitor.request.post(path + "/stop")).status()).toBe(404);
  expect((await request.post(path + "/stop")).ok()).toBeTruthy();
  expect((await (await request.get(path)).json()).status).toBe("stopped");
  await visitor.reload();
  await expect(frame.getByText("计数 1")).toBeVisible();
  expect((await request.post(path + "/restart")).ok()).toBeTruthy();
  await visitor.reload();
  await expect(frame.getByText("计数 1")).toBeVisible();
  expect((await request.delete(path)).status()).toBe(400);
  expect(
    (await visitor.request.delete(path, { data: { confirm: id } })).status(),
  ).toBe(404);
  await page.goto("/demo/" + id);
  await page.getByRole("button", { name: "停止运行" }).click({ timeout: 3000 });
  await expect(page.getByText("已停止运行")).toBeVisible();
  await page.reload();
  await expect(page.frameLocator("iframe").getByText("计数 1")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "删除作品" }).click();
  await expect(page).toHaveURL("/");
  expect((await request.get("/runtime/" + id + "/")).status()).toBe(404);
  await visitor.close();
});
test("默认容量下四个并发启动仅三个成功", async ({ request }) => {
  test.skip(process.env.TEST_CAPACITY !== "1", "需独占空闲的默认容量环境");
  await request.get("/api/demos");
  const paths = await Promise.all(
    Array.from(
      { length: 4 },
      async () =>
        "/api/demos/" +
        (
          await (
            await request.post("/api/demos", { data: { prompt: "并发测试" } })
          ).json()
        ).id,
    ),
  );
  try {
    const results = await Promise.all(
      paths.map((path) =>
        request.post(path + "/fixture", { data: { fixture: "static" } }),
      ),
    );
    expect(results.map((r) => r.status()).sort()).toEqual([200, 200, 200, 503]);
  } finally {
    for (const path of paths)
      await request.delete(path, { data: { confirm: path.split("/").at(-1) } });
  }
});
