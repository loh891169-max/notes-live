import { defineConfig, devices } from '@playwright/test';

// WebKit is Safari's engine, the closest thing to an iPad that runs here.
export default defineConfig({
  testDir: 'e2e',
  use: { ...devices['iPad Pro 11 landscape'], baseURL: 'http://localhost:5199' },
  webServer: { command: 'npx vite --port 5199 --strictPort', url: 'http://localhost:5199' },
});
