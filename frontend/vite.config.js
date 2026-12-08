import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'

const apiProxy = {
  '/api': {
    // macOS AirPlay uses port 5000, so the API runs on 5011 locally.
    target: process.env.API_PROXY_TARGET || 'http://localhost:5011',
    changeOrigin: true,
    secure: false,
    cookieDomainRewrite: 'localhost',
  },
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5183,
    strictPort: true,
    proxy: apiProxy,
  },
  preview: {
    port: 4183,
    strictPort: false,
    proxy: apiProxy,
  },
})
