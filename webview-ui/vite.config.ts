import { defineConfig } from 'vite'
import { resolve } from 'path'

export default defineConfig({
  build: {
    outDir: resolve(__dirname, '../media'), // <--- output to media/
    emptyOutDir: true,
    manifest: true,
  },
  base: './',
})
