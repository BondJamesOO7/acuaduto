import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The frontend is a static Vite app. The serverless functions in api/ are deployed next to it (Vercel) and called with
// relative paths such as /api/health. In development they are not served by Vite: point VITE_API_BASE_URL at a deployed
// preview, or run the functions with the host's own dev tool.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
})
