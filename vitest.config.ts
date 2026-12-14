import { resolve } from 'path'
import { configDefaults, defineConfig } from 'vitest/config'
import { releaseNotesPlugin } from './scripts/release-notes-plugin'

export default defineConfig({
  // `virtual:vicu-release-notes` (Settings, About), so a test may import a module that reads it.
  plugins: [releaseNotesPlugin({ root: __dirname })],
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src/renderer'),
      // The host seam (src/main/host); the web build maps it to src/web/host instead.
      '@host': resolve(__dirname, 'src/main/host'),
    },
  },
  test: {
    globals: false,
    // The guard tests scan every file under src/renderer; on a busy machine that passes 5 s.
    testTimeout: 30_000,
    exclude: [...configDefaults.exclude, '**/out/**', '**/.claude/**'],
  },
})
