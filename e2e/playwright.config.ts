import { defineConfig } from "@playwright/test";

// Focus-loop E2E suite. Runs against a dev server pointed at a LOCAL test
// database — never production. Start the server with:
//
//   DATABASE_URL=postgres://energyos@localhost:55432/energyos_e2e \
//   AUTH_ALLOW_UNVERIFIED=true FOCUS_E2E=1 npx next dev -p 3100
//
// then: E2E_BASE_URL=http://localhost:3100 npx playwright test -c e2e/playwright.config.ts
export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
  },
  projects: [{ name: "api" }],
});
