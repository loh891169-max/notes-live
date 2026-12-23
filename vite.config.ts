import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

export default defineConfig({
  // Runs `react` imports on Preact, which does the same in a fraction of the size.
  plugins: [preact()],
  test: {
    environment: 'node',
    include: ['src/test/**/*.test.ts'],
  },
});
