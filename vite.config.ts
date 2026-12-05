import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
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
      //basicSsl() // Enable HTTPS for local development - needed for camera access
    ],
    server: {
      host: true,  // Allow network access (0.0.0.0)
      port: 5173,
    },
  }
})
