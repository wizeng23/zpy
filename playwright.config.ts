import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // a game has a hundred or so cards to draw before anyone can play
  timeout: 120_000,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', {open: 'never'}]] : 'list',
  use: {
    trace: 'retain-on-failure',
    viewport: {width: 1400, height: 1000},
  },
});
