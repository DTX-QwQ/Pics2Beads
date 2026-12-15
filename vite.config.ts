import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { offline } from './scripts/offline.mjs'

export default defineConfig({
  plugins: [vue(), offline()],
})
