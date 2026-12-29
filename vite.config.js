import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [react(), tailwindcss(), VitePWA({
    strategies: 'injectManifest', srcDir: 'src/sw', filename: 'sw.js', registerType: 'autoUpdate',
    manifest: false, // public/manifest.webmanifest is hand-written
    injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'], maximumFileSizeToCacheInBytes: 4 * 1024 * 1024 },
    devOptions: { enabled: false },
  })],
  build: { chunkSizeWarningLimit: 900 },
  server: { port: 5174, strictPort: true },
})
