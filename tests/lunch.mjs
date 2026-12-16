// Explicit, standalone acceptance run. Never collected by playwright test.
import { chromium, firefox, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const baseURL = "http://127.0.0.1:8080";
const profile = join(homedir(), ".local/share/atoms-lunch");
const record = join(profile, "demo-id");
const mode = process.argv[2];
if (!["--generate-once", "--check"].includes(mode))
  throw Error(
    "请明确指定 --generate-once（产生模型费用）或 --check（复用作品）",
  );
const generate = mode === "--generate-once";
if (generate) {
  await mkdir(join(homedir(), ".local/share"), { recursive: true });
  await mkdir(profile, { mode: 0o700 });
}
const prompt = `请直接一次完成精致简洁、手机友好的中文「团队午餐投票」，无需澄清。只写 atoms.json 和一个 server.mjs，用 Node 24 内置 http、node:sqlite DatabaseSync 在 /workspace/data/lunch.sqlite 持久保存，多浏览器共享。首页内联 CSS 和原生 JS，所有 fetch 使用 ./ 相对路径，监听 0.0.0.0:8080。仅首次初始化两家虚构餐厅“青禾面馆”“暖阳小厨”，各零票。唯一文本框输入餐厅名，按钮“添加餐厅”提交。用一个 ol 列排行榜，按票数降序，同票按添加先后；每家一个 li，显示名称、N 票和一个按钮“投票”，不限次数每次加一，操作后立即更新，刷新同步。无需登录、外部资源或模型功能。不启动服务，交给平台启动验证。`;
let id = generate ? undefined : await readFile(record, "utf8");
const creator = await chromium.launchPersistentContext(profile, { baseURL });
try {
  const page = creator.pages()[0];
  if (generate) {
    await page.goto("/");
    await page.getByLabel("描述你的想法").fill(prompt);
    await page.getByRole("button", { name: "创建 Demo" }).click();
    await page.waitForURL("**/demo/*");
    id = new URL(page.url()).pathname.split("/").at(-1);
    await writeFile(record, id);
  } else await page.goto("/demo/" + id);
  const path = "/api/demos/" + id;
  console.log(baseURL + "/share/" + id + "/");
  let result;
  await expect
    .poll(
      async () => {
        const tasks = await (await page.request.get(path + "/tasks")).json();
        expect(tasks).toHaveLength(1);
        const { status, elapsedMs, calls, inputTokens, outputTokens, repairs } =
          tasks[0];
        result = {
          status,
          elapsedMs,
          calls,
          inputTokens,
          outputTokens,
          repairs,
        };
        return status;
      },
      { timeout: 630000, intervals: [5000] },
    )
    .not.toMatch(/^(queued|running|verifying|repairing)$/);
  console.log(result);
  expect(result.status).toBe("succeeded");
  await expect(page.getByText("已完成", { exact: true })).toBeVisible();
  const visitorBrowser = await firefox.launch();
  try {
    const visitor = await visitorBrowser.newPage({ baseURL });
    const preview = page.frameLocator("iframe");
    const share = visitor.frameLocator("iframe");
    const rows = preview.locator("ol li");
    await expect(
      preview.getByText("青禾面馆", { exact: false }).first(),
    ).toBeVisible({ timeout: 20000 });
    await expect(
      preview.getByText("暖阳小厨", { exact: false }).first(),
    ).toBeVisible();
    const restaurant = rows.filter({ hasText: "山茶食堂" });
    if (!(await restaurant.count())) {
      await preview.getByRole("textbox").fill("山茶食堂");
      await preview.getByRole("button", { name: "添加餐厅" }).click();
      await expect(rows.last()).toContainText(/山茶食堂.*0\s*票/s);
    }
    const before = Number(
      (await restaurant.innerText()).match(/(\d+)\s*票/)[1],
    );
    await visitor.goto("/share/" + id + "/");
    await share
      .locator("ol li")
      .filter({ hasText: "山茶食堂" })
      .getByRole("button", { name: "投票" })
      .click();
    const winner = new RegExp("山茶食堂.*?\\b" + (before + 1) + "\\s*票", "s");
    await expect(share.locator("ol li").first()).toContainText(winner);
    await page.reload();
    await expect(rows.first()).toContainText(winner, { timeout: 20000 });
    for (const action of ["stop", "restart"]) {
      expect((await page.request.post(path + "/" + action)).ok()).toBeTruthy();
      if (action === "stop")
        expect((await (await page.request.get(path)).json()).status).toBe(
          "stopped",
        );
      await visitor.reload();
      await expect(share.locator("ol li").first()).toContainText(winner, {
        timeout: 20000,
      });
      console.log(action, "通过");
    }
  } finally {
    await visitorBrowser.close();
  }
} finally {
  await creator.close();
}
