import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { offline } from './scripts/offline.mjs'

export default defineConfig(({ mode }) => {
  const host = loadEnv(mode, '.', 'TAURI_').TAURI_DEV_HOST
  return {
    plugins: [vue(), offline()],
    build: { rolldownOptions: { input: ['index.html', 'home.html'] } },
    server: mode === 'tauri' ? {
      host: host || '127.0.0.1',
      port: 1420,
      strictPort: true,
      hmr: host ? { host, protocol: 'ws', port: 1421 } : undefined,
      watch: { ignored: ['**/src-tauri/**', '**/target/**'] },
    } : undefined,
  }
})
