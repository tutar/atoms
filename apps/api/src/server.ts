import { buildApp } from "./app";
const app = buildApp();
await app.listen({
  port: Number(process.env.API_PORT ?? 3000),
  host: process.env.API_HOST ?? "127.0.0.1",
});
