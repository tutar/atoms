import { defineConfig } from "@playwright/test";
const baseURL = process.env.TEST_URL ?? "http://127.0.0.1:5192";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  use: { baseURL },
  webServer: process.env.TEST_URL
    ? undefined
    : [
        {
          command: "pnpm --filter @atoms/api start",
          env: { API_PORT: "3192", DB_PATH: ":memory:" },
          url: "http://127.0.0.1:3192/api/demos",
        },
        {
          command:
            "pnpm --filter @atoms/web dev --port 5192 --strictPort --host 127.0.0.1",
          env: { API_ORIGIN: "http://127.0.0.1:3192" },
          url: baseURL,
        },
      ],
});
