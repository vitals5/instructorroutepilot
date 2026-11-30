import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { getAppBuildDefines } from './vite.config';

export default defineConfig({
  plugins: [react()],
  define: getAppBuildDefines(),
  test: {
    environment: 'node',
    include: ['src/__tests__/**/*.test.ts'],
  },
});
