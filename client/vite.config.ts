import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // по умолчанию локальный сервер; для удалённого задайте DEV_API_TARGET в .env.development.local
  const target = env.DEV_API_TARGET || 'http://localhost:5001'

  return {
    plugins: [react()],
    base: '/',
    server: {
      host: '0.0.0.0',
      proxy: {
        '/api': {
          target,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
        },
        '/static': { target, changeOrigin: true },
        '/socket.io': { target, changeOrigin: true, ws: true },
      },
    },
  }
})