import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { BrowserRouter } from 'react-router'
import App from './App.tsx'
import { UpdatePrompt } from './pwa/UpdatePrompt'
import { initializeFirebase } from './services/firebase.service'
import { BootError } from './components/BootError'
import { initMonitoring } from './services/monitoring'

// First, so errors during start-up are reported too (H5)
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
    createRoot(document.getElementById('root')!).render(<BootError error={error} />)
  })
