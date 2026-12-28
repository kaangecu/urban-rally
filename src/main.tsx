import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { BrowserRouter } from 'react-router'
import App from './App.tsx'
import { UpdatePrompt } from './pwa/UpdatePrompt'
import { initializeFirebase } from './services/firebase.service'
import { BootError } from './components/BootError'
import { AppErrorBoundary } from './components/AppErrorBoundary'

// Initialize Firebase before rendering app
initializeFirebase()
  .then(() => {
    console.log('🔥 Firebase ready, rendering app...')
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <AppErrorBoundary>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AppErrorBoundary>
        <UpdatePrompt />
      </StrictMode>,
    )
  })
  .catch((error) => {
    console.error('Failed to initialize Firebase:', error)
    createRoot(document.getElementById('root')!).render(<BootError error={error} />)
  })
