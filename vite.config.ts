import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1]
const base = repositoryName ? `/${repositoryName}/` : '/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: '自己研鑽 日常管理',
        short_name: '自己研鑽',
        description: '継続と日常を管理し、ステータスを育てるアプリ',
        theme_color: '#f6f7f4',
        background_color: '#f6f7f4',
        display: 'standalone',
        start_url: './',
        scope: './',
        lang: 'ja',
        icons: [{ src: 'pwa-192.svg', sizes: '192x192', type: 'image/svg+xml' }, { src: 'pwa-512.svg', sizes: '512x512', type: 'image/svg+xml' }]
      }
    })
  ],
})
