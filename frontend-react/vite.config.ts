import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const backendTarget = process.env.VITE_BACKEND_URL ?? 'http://localhost:3001'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5174,
    proxy: {
      '/api': {
        target: backendTarget,
        changeOrigin: true,
        ws: true,
      },
      '/events': {
        target: backendTarget,
        changeOrigin: true,
        ws: true,
      },
      '/images': {
        target: backendTarget,
        changeOrigin: true,
      },
    },
  },
})
