import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'

// CF-Server-Monitor 主题：产物必须是根目录 index.html + assets/
// 本地联调可通过 .env.local 或环境变量指定 VITE_API_TARGET（默认本地 Worker http://127.0.0.1:8787）
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.VITE_API_TARGET || 'http://127.0.0.1:8787'

  const proxy = {
    '/api': { target: apiTarget, changeOrigin: true, ws: true },
    '/flags': { target: apiTarget, changeOrigin: true },
    '/os-icons': { target: apiTarget, changeOrigin: true },
  }

  return {
    plugins: [react(), tailwindcss()],
    base: '/',
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: { proxy },
    preview: { proxy },
    build: {
      outDir: 'dist',
      assetsDir: 'assets',
      emptyOutDir: true,
    },
  }
})
