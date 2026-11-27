import { defineConfig, chromium } from '@playwright/test';
import fs from 'node:fs';

function resolveChromiumExecutablePath(): string | undefined {
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }
  const defaultExec = chromium.executablePath();
  if (fs.existsSync(defaultExec)) {
    return defaultExec;
  }
  const containerShell =
    '/ms-playwright/chromium_headless_shell-1247/chrome-headless-shell-linux64/chrome-headless-shell';
  if (fs.existsSync(containerShell)) {
    return containerShell;
  }
  return undefined;
}

const E2E_PORT = Number(process.env.E2E_PORT || 4173);
const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: E2E_BASE_URL,
    locale: 'zh-CN',
    headless: true,
    acceptDownloads: true,
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath: resolveChromiumExecutablePath(),
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    },
  },
  webServer: {
    command: `PORT=${E2E_PORT} NODE_ENV=production node server.ts`,
    url: E2E_BASE_URL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
