import { chromium } from "@playwright/test";

export async function check(base, id, signal) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    timeout: 10000,
  });
  const close = () => browser.close();
  signal?.addEventListener("abort", close, { once: true });
  try {
    signal?.throwIfAborted();
    const page = await browser.newPage({ serviceWorkers: "block" });
    const url = base + "/runtime/" + id + "/";
    await page.route("**/*", (route) =>
      route.request().url().startsWith(url) ? route.continue() : route.abort(),
    );
    await page.routeWebSocket("**/*", (socket) => socket.close());
    let exception = false;
    page.on("pageerror", () => {
      exception = true;
    });
    const response = await page.goto(url, { timeout: 10000 });
    if (!response?.ok()) return "http";
    // Allow asynchronous startup, including failures after the first paint.
    await page.waitForTimeout(1200);
    if (exception) return "exception";
    const visible = await page.evaluate(() => {
      for (const el of document.querySelectorAll("body,body *")) {
        if (
          !el.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          })
        )
          continue;
        const box = el.getBoundingClientRect();
        if (
          !box.width ||
          !box.height ||
          box.right <= 0 ||
          box.bottom <= 0 ||
          box.x >= innerWidth ||
          box.y >= innerHeight
        )
          continue;
        if (el instanceof HTMLCanvasElement && el.width && el.height) {
          const sample = document.createElement("canvas");
          sample.width = Math.min(el.width, 1024);
          sample.height = Math.min(el.height, 1024);
          const ctx = sample.getContext("2d");
          ctx.drawImage(el, 0, 0, sample.width, sample.height);
          if (
            ctx
              .getImageData(0, 0, sample.width, sample.height)
              .data.some((v, i) => i % 4 === 3 && v)
          )
            return true;
        }
        if (el instanceof SVGGeometryElement) {
          const style = getComputedStyle(el);
          if (
            (style.fill !== "none" && Number(style.fillOpacity)) ||
            (style.stroke !== "none" && Number(style.strokeOpacity))
          )
            return true;
        }
        if (el.matches("img,input,textarea,select,button,video")) return true;
        if (
          [...el.childNodes].some(
            (n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim(),
          )
        )
          return true;
      }
      return false;
    });
    return exception ? "exception" : visible ? "ok" : "blank";
  } finally {
    signal?.removeEventListener("abort", close);
    await close();
  }
}
