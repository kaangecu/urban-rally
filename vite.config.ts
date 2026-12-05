import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { resolveFirebaseConfig } from './src/config/environment'

// https://vite.dev/config/
export default defineConfig(({ command, mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
  // A staging build, or any build given a project, must point at the right
  // one (H1). The plain CI build has no Firebase config and skips this.
  if (command === 'build' && (mode === 'staging' || env.VITE_FIREBASE_PROJECT_ID)) {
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
