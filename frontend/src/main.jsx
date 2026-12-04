import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import "@fontsource/inter"
import axios from 'axios'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as Sentry from '@sentry/react'

// Initialize Sentry for React client crash monitoring & security exploit defense
const VITE_SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN

if (VITE_SENTRY_DSN) {
  Sentry.init({
    dsn: VITE_SENTRY_DSN,
    integrations: [
      Sentry.browserTracingIntegration(),
      Sentry.replayIntegration({
        maskAllText: true,
        blockAllMedia: true,
      }),
    ],
    tracesSampleRate: 0.1,
    replaysSessionSampleRate: 0.05,
    replaysOnErrorSampleRate: 1.0,
    environment: import.meta.env.MODE || 'development',
    beforeSend(event) {
      // 1. Filter benign browser layout & transient network noise
      const message = (event.message || (event.exception?.values?.[0]?.value) || '').toLowerCase()
      if (
        message.includes('resizeobserver loop') ||
        message.includes('failed to fetch') ||
        message.includes('network error') ||
        message.includes('aborterror') ||
        message.includes('load failed') ||
        message.includes('chrome-extension://') ||
        message.includes('moz-extension://')
      ) {
        return null
      }

      // 2. Scrub sensitive authorization and session tokens
      if (event.request && event.request.headers) {
        delete event.request.headers['Authorization']
        delete event.request.headers['Cookie']
      }
      return event
    },
  })
}

// Apply the brand fonts once available so a slow font service cannot delay first paint.
const workspaceFonts = document.getElementById('workspace-fonts')
if (workspaceFonts) {
  const enableFonts = () => { workspaceFonts.media = 'all' }
  if (workspaceFonts.sheet) enableFonts()
  else workspaceFonts.addEventListener('load', enableFonts, { once: true })
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      refetchOnWindowFocus: false,
      refetchIntervalInBackground: false, // Do not poll when tab/browser is in background
      retry: 1
    },
  },
})

// Hydrate user's persisted theme ('dark' or 'light') cleanly without overriding Light Mode
const savedTheme = localStorage.getItem('theme')
const initialTheme = savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'dark'
document.documentElement.setAttribute('data-theme', initialTheme)
document.documentElement.classList.toggle('dark', initialTheme === 'dark')
document.documentElement.classList.toggle('light', initialTheme === 'light')
axios.defaults.withCredentials = true

import { RouterProvider } from '@tanstack/react-router'
import { router } from './router.jsx'

import { GoogleOAuthProvider } from '@react-oauth/google'

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || 'dummy-client-id-for-dev.apps.googleusercontent.com'

function ErrorFallback({ error, resetError }) {
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-6 text-center select-none"
      style={{ background: 'var(--bg, #111513)', color: 'var(--text, #f2f4f0)' }}
    >
      <div
        className="w-12 h-12 rounded-full flex items-center justify-center mb-4"
        style={{ background: 'color-mix(in oklab, var(--coral, #ff9a7c) 16%, transparent)', border: '1px solid color-mix(in oklab, var(--coral, #ff9a7c) 35%, transparent)' }}
      >
        <span style={{ color: 'var(--bad, #ff9a7c)', fontWeight: 700, fontSize: 18 }}>!</span>
      </div>
      <h1 className="text-xl font-bold mb-2 tracking-tight">Application Interface Notice</h1>
      <p className="text-sm max-w-md mb-6 leading-relaxed" style={{ color: 'var(--muted, #c2c7c1)' }}>
        An unexpected interface exception occurred. The runtime protection layer has intercepted this state to safeguard your session data.
      </p>
      <div className="flex gap-3">
        <button
          onClick={() => {
            if (resetError) resetError()
            window.location.reload()
          }}
          className="sylva-btn sylva-btn--primary"
        >
          Reload Interface
        </button>
      </div>
    </div>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Sentry.ErrorBoundary fallback={ErrorFallback} showDialog={false}>
      <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </GoogleOAuthProvider>
    </Sentry.ErrorBoundary>
  </React.StrictMode>,
)
