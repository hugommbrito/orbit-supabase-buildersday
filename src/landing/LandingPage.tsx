import '@fontsource-variable/geist/wght.css'
import '@fontsource/space-mono/latin-400.css'
import { Link } from 'react-router-dom'
import { ConstellationPreview } from './ConstellationPreview'
import './landing.css'

export function LandingPage() {
  return (
    <main className="orbit-landing">
      <header className="orbit-landing__header">
        <Link to="/" className="orbit-landing__brand">
          <img src="/orbit.svg" width="36" height="36" alt="" />
          Orbit
        </Link>
        <span className="orbit-landing__event">Supabase Builder Day · Toronto</span>
        <Link to="/wall" className="orbit-landing__live">
          <span aria-hidden="true" />
          Live map <span className="orbit-landing__arrow" aria-hidden="true">↗</span>
        </Link>
      </header>

      <div className="orbit-landing__hero">
        <section className="orbit-landing__intro" aria-labelledby="orbit-title">
          <h1 id="orbit-title">Find your <em>constellation</em> of ideas</h1>
          <p>See who’s building something like you. Add your project and watch it light up on the live map.</p>
          <Link to="/join" className="orbit-landing__join">Add my project <span aria-hidden="true">↗</span></Link>
        </section>
        <ConstellationPreview />
      </div>
    </main>
  )
}
