import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // Auto-register the service worker and take over on new deploys
      registerType: 'autoUpdate',

      // The installable-app identity (Add to Home Screen)
      manifest: {
        name: 'Offline Field PoC',
        short_name: 'OfflinePoC',
        description: 'Offline-first field data collection proof of concept',
        theme_color: '#aa3bff',
        background_color: '#ffffff',
        display: 'standalone',
        icons: [
          {
            src: 'favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },

      workbox: {
        // Precache the app shell: every built JS/CSS/HTML file + these assets.
        // This is what makes the app OPEN while offline.
        globPatterns: ['**/*.{js,css,html,svg,png}'],

        // Runtime caching: rules for things fetched while browsing.
        // (Map tiles get their own CacheFirst rule in the map step.)
        runtimeCaching: [
          {
            // Never cache our API — those must hit the network (or fail
            // into the IndexedDB queue). Caching a POST/GET here would
            // mask real failures from the sync engine.
            urlPattern: /^\/api\//,
            handler: 'NetworkOnly',
          },
          {
            // OSM map tiles: CacheFirst = once a tile is cached, always
            // serve it from cache (tiles rarely change). Every tile viewed
            // online is thereafter available offline.
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\/.*/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'osm-tiles',
              expiration: {
                maxEntries: 2000, // ~2000 tiles ≈ a decent work area across zooms
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
  preview: {
    proxy: {
      '/api': 'http://localhost:4000',
    },
  },
})
