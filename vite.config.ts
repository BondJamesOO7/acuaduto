import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { devApi } from './scripts/dev-api'

// The frontend is a static Vite app. The serverless functions in api/ are deployed next to it (Vercel) and called with
// relative paths such as /api/wallet/overview. In development the devApi plugin serves the same files from this server.
export default defineConfig({
  plugins: [react(), devApi()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
