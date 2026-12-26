import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { BrowserRouter } from 'react-router'
import App from './App.tsx'
import { UpdatePrompt } from './pwa/UpdatePrompt'
import { initializeFirebase } from './services/firebase.service'
import { BootError } from './components/BootError'
import { initMonitoring, reportError } from './services/monitoring'

// Before Firebase starts, so a failed start can be reported (H5). Errors while
// the modules above load, and uncaught ones before Sentry's chunk arrives, are not.
initMonitoring()

// Initialize Firebase before rendering app
initializeFirebase()
  .then(() => {
    console.log('🔥 Firebase ready, rendering app...')
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <BrowserRouter>
          <App />
        </BrowserRouter>
        <UpdatePrompt />
      </StrictMode>,
    )
  })
  .catch((error) => {
    console.error('Failed to initialize Firebase:', error)
    void reportError(error)
    createRoot(document.getElementById('root')!).render(<BootError error={error} />)
  })
