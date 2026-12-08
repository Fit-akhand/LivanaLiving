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
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (
            id.includes('/recharts/') ||
            id.includes('/d3-') ||
            id.includes('/victory-vendor/') ||
            id.includes('/react-smooth/')
          ) {
            return 'vendor-charts'
          }
          if (id.includes('/tesseract.js')) {
            return 'vendor-ocr'
          }
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router') ||
            id.includes('/scheduler/')
          ) {
            return 'vendor-react'
          }
          if (
            id.includes('/@tanstack/react-query') ||
            id.includes('/axios/') ||
            id.includes('/zustand/')
          ) {
            return 'vendor-data'
          }
          return undefined
        },
      },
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
