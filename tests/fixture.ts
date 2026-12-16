import { type Page } from "@playwright/test";

const created = new WeakMap<Page, string[]>();
export async function createFixtureDemo(page: Page, prompt: string) {
  const { id } = await (
    await page.request.post("/api/demos", { data: { prompt } })
  ).json();
  created.set(page, [...(created.get(page) ?? []), id]);
  return id as string;
}
export async function cleanupFixtures({ page }: { page: Page }) {
  for (const id of created.get(page) ?? [])
    await page.request.delete("/api/demos/" + id, { data: { confirm: id } });
}
