import { defineConfig } from '@playwright/test'

const ci=!!process.env.CI
const useDev=!ci&&process.env.E2E_USE_DEV==='1'
const baseURL=useDev?'http://127.0.0.1:3000':'http://127.0.0.1:4174'

export default defineConfig({
  testDir: './e2e',
  forbidOnly: ci,
  workers: ci?2:undefined,
  reporter: ci?'list':undefined,
  timeout: 30000,
  use: { baseURL, trace: 'off' },
  globalSetup: useDev?undefined:'./e2e/startServer.ts',
})
