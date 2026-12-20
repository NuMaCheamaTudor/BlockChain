import { defineConfig } from 'vite'
import { receiptArchive } from './scripts/receipt-archive.mjs'

// Development only. The app reaches the trusted-local Alto bundler same-origin at /bundler
// (ctx.bundlerUrl = '/bundler'), so Alto keeps CORS disabled and no other website can call it.
// Both the dev server and Alto stay on loopback. MetaMask talks to Anvil directly.
export default defineConfig({
  plugins: [receiptArchive()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/bundler': { target: 'http://127.0.0.1:4337', rewrite: path => path.replace(/^\/bundler/, '') || '/' }
    }
  }
})
