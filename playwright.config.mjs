import { defineConfig } from '@playwright/test'

// Browser suites against the real local stack (Anvil, attested deployment, Alto, Kubo, Vite).
//   npx playwright test --project=injected   React UI with a labelled EIP-1193 test bridge, no wallet extension
//   npx playwright test --project=metamask   the same UI driven through the real MetaMask extension
// Both start a fresh stack through scripts/stack.mjs on the documented loopback ports.
const port = Number(process.env.APP_PORT ?? 5173)

export default defineConfig({
  testDir: 'e2e',
  timeout: 300_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: `http://127.0.0.1:${port}/`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: `node scripts/stack.mjs --app-port ${port}`,
    url: `http://127.0.0.1:${port}/`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: 'pipe',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
  projects: [
    { name: 'injected', testMatch: /injected\.spec\.mjs$/ },
    { name: 'metamask', testMatch: /metamask\.spec\.mjs$/ },
  ],
})
