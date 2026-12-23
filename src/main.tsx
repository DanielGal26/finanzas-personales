import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import { App } from './App'
import { DataProvider } from './features/data'
import './index.css'
import { startPwa } from './pwa'
import { ToastProvider } from './ui/toast'

startPwa()
const root = document.getElementById('root')
if (!root) throw new Error('Falta #root')
createRoot(root).render(
  <StrictMode>
    <HashRouter>
      <DataProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </DataProvider>
    </HashRouter>
  </StrictMode>,
)
