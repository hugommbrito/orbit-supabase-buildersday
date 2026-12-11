import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { LandingPage } from './landing/LandingPage'
import { ParticipantPage } from './participant/ParticipantPage'
import { supabase } from './supabase'
import './main.css'

const WallPage = lazy(async () => {
  const { WallPage } = await import('./wall/WallPage')
  return { default: WallPage }
})

const joinUrl = new URL('/', window.location.origin).href
const unavailable = (
  <main className="orbit-unavailable">
    <h1>Orbit</h1>
    <p role="status">The connection to the builder map has not been configured.</p>
  </main>
)

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/join" element={supabase ? <ParticipantPage supabase={supabase} /> : unavailable} />
      <Route
        path="/wall"
        element={supabase ? (
          <Suspense fallback={<p className="orbit-unavailable" role="status">Loading the builder map…</p>}>
            <WallPage supabase={supabase} joinUrl={joinUrl} />
          </Suspense>
        ) : unavailable}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter>,
)
