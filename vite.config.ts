import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ command, isPreview }) => ({
  // Production builds (and `vite preview`) are served from https://firezenk.github.io/tiny-dungeon/.
  base: command === 'build' || isPreview ? '/tiny-dungeon/' : '/',
}))
