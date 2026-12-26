import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { manifest } from './src/pwa/manifest'
import { buildNeedsFirebaseConfig, resolveFirebaseConfig } from './src/config/environment'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
  // A deploy build must point at the right project (H1), so an empty
  // environment fails here instead of shipping an app that can't start
  if (command === 'build' && buildNeedsFirebaseConfig(mode, env)) {
    resolveFirebaseConfig(env, mode)
  }

  return {
    plugins: [
      react(),
      VitePWA({
        // A new version waits for the player to tap "Update" (src/pwa/UpdatePrompt.tsx)
        registerType: 'prompt',
        // Same file name as the old hand-written worker, so installed phones pick this one up
        filename: 'sw.js',
        manifest,
        includeAssets: ['apple-touch-icon.png'],
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          cleanupOutdatedCaches: true,
          navigateFallback: '/index.html',
          // Firebase Auth's own pages (email link, popups) must reach the network
          navigateFallbackDenylist: [/^\/__\//],
          // Firestore, Storage, Auth and Functions match no route, so their
          // requests skip the service worker and are never cached
          runtimeCaching: [
            {
              // Map tiles ({z}/{x}/{y}.png from any provider), capped in number and age
              urlPattern: ({ url }) => /\/\d+\/\d+\/\d+(@2x)?\.(png|jpg|jpeg|webp)$/.test(url.pathname),
              handler: 'CacheFirst',
              options: {
                cacheName: 'map-tiles',
                // Tiles are CORS requests (crossOrigin on the TileLayer), so only real
                // 200 responses are kept: an opaque one counts as ~7 MB of quota
                expiration: { maxEntries: 500, maxAgeSeconds: 7 * 24 * 60 * 60, purgeOnQuotaError: true },
                cacheableResponse: { statuses: [200] },
              },
            },
          ],
        },
      }),
      //basicSsl() // Enable HTTPS for local development - needed for camera access
    ],
    server: {
      host: true,  // Allow network access (0.0.0.0)
      port: 5173,
    },
  }
})
