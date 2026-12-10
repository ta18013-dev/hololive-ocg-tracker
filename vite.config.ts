import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// base './' 讓同一份建置可放在任何子路徑（GitHub Pages 的 /repo-name/、本機資料夾等）
export default defineConfig({
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'hololive OCG 收藏紀錄',
        short_name: 'OCG 收藏',
        lang: 'zh-TW',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#181820',
        theme_color: '#181820',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        navigateFallback: 'index.html',
        // OCR 引擎檔案很大，不在安裝時預先下載；第一次進入掃描畫面時才下載並快取（見下方 runtimeCaching）
        globIgnores: ['paddle/**'],
        // 卡表與價格是經常更新的資料：優先走網路，離線時退回快取
        runtimeCaching: [
          {
            // 鏡頭讀卡的 OCR 引擎與字形資料：第一次使用時下載，之後離線也能掃描（掃描規劃 7.3）
            urlPattern: ({ url }: { url: URL }) => url.pathname.includes('/paddle/'),
            handler: 'CacheFirst',
            options: { cacheName: 'paddle-ocr', expiration: { maxEntries: 10 } }
          },
          {
            urlPattern: ({ url }: { url: URL }) => url.pathname.includes('/data/'),
            handler: 'NetworkFirst',
            options: { cacheName: 'tracker-data', networkTimeoutSeconds: 5 }
          },
          {
            // 官方卡圖：看過一次就存在裝置上，之後離線也能顯示（規劃 12.1）。跨網站圖片的回應狀態為 0（opaque）也要能快取。
            urlPattern: ({ url }: { url: URL }) => url.hostname === 'hololive-official-cardgame.com' && /\.(png|jpe?g|webp)$/i.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'official-card-images',
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 60 * 24 * 365 }
            }
          }
        ]
      }
    })
  ]
});
