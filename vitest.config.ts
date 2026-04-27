import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': resolve(__dirname, 'src/shared'),
      '@': resolve(__dirname, 'src/renderer/src'),
      // Tests use a separately-installed copy of better-sqlite3 so the
      // electron-rebuilt copy in node_modules/better-sqlite3 (NODE_MODULE_VERSION
      // mismatched against plain Node) doesn't have to be rebuilt for tests.
      'better-sqlite3': resolve(__dirname, 'node_modules/better-sqlite3-test')
    }
  },
  test: {
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    environment: 'node',
    // Tests share a stateful electron mock; running test files in parallel
    // would let one file's BrowserWindow.instances bleed into another.
    fileParallelism: false,
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.d.ts',
        'src/main/index.ts',
        'src/renderer/src/main.tsx',
        'src/renderer/src/notification/main.tsx',
        'src/renderer/index.html',
        'src/renderer/notification.html'
      ],
      thresholds: {
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90
      }
    }
  }
})
