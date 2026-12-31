import { defineConfig } from '@playwright/test'

const ci=!!process.env.CI
const channel=process.env.E2E_CHANNEL
if(channel&&channel!=='chrome'&&channel!=='msedge')throw new Error('E2E_CHANNEL must be chrome or msedge')
const useDev=!ci&&process.env.E2E_USE_DEV==='1'
const baseURL=useDev?'http://127.0.0.1:3000':'http://127.0.0.1:4174'

export default defineConfig({
  testDir: './e2e',
  forbidOnly: ci,
  workers: ci?2:undefined,
  reporter: ci?'list':undefined,
  timeout: 30000,
  updateSnapshots:'none',
  use: { baseURL, trace: 'off', ...(channel?{channel}:{}) },
  globalSetup: useDev?undefined:'./e2e/startServer.ts',
})
