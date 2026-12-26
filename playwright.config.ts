import { defineConfig } from '@playwright/test'

const baseURL=process.env.E2E_USE_DEV==='1'?'http://127.0.0.1:3000':'http://127.0.0.1:4174'

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  use: { baseURL, trace: 'off' },
  webServer: process.env.E2E_USE_DEV==='1'?undefined:{
    command: 'npx vite --host 127.0.0.1 --port 4174 --strictPort',
    url: 'http://127.0.0.1:4174/e2e/harness.html',
    reuseExistingServer: false,
    timeout: 60000,
  },
})
