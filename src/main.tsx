import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { HashRouter } from 'react-router-dom'
import '@fontsource-variable/noto-sans-thai'
import './index.css'
import App from './App'
import { guardDraftNavigation } from './components/draftNavigation'
import { queryClient } from './lib/queryClient'
window.addEventListener('popstate',guardDraftNavigation,true)
createRoot(document.getElementById('root')!).render(
  <StrictMode><QueryClientProvider client={queryClient}><HashRouter><App /></HashRouter></QueryClientProvider></StrictMode>,
)
