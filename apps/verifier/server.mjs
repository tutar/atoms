import { createServer } from "node:http";
import { check } from "./render.mjs";

createServer(async (req, res) => {
  if (req.method !== "POST" || !/^\/[a-f0-9-]{36}$/.test(req.url))
    return res.writeHead(404).end();
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  try {
    res.end(
      await check(
        "http://web",
        req.url.slice(1),
        AbortSignal.any([controller.signal, AbortSignal.timeout(25000)]),
      ),
    );
  } catch {
    res.writeHead(503).end();
  }
}).listen(3003);
