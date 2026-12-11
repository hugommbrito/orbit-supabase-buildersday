import type { SupabaseClient } from '@supabase/supabase-js'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import ForceGraph2D, { type ForceGraphMethods, type NodeObject } from 'react-force-graph-2d'
import { useSearchParams } from 'react-router-dom'
import { GalaxyBackdrop } from './GalaxyBackdrop'
import { useWallSnapshot } from './useWallSnapshot'
import { EMPTY_GRAPH, LINK_FADE_MS, STAR_PULSE_MS, type Connection, type Star } from './wallGraph'
import './wall.css'

type WallPageProps = {
  supabase: SupabaseClient
  joinUrl: string
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const ACCENT = '#3ECF8E'
const GREEN = '62, 207, 142'

function starRadius(scale: number, depth: number) {
  return Math.min(7, Math.max(3, 3.2 * scale)) * (0.77 + depth * 0.5) / scale
}

function paintCircle(context: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fill()
}

function paintStarPointerArea(node: NodeObject<Star>, color: string, context: CanvasRenderingContext2D, scale: number) {
  if (node.x === undefined || node.y === undefined) return
  context.fillStyle = color
  paintCircle(context, node.x, node.y, starRadius(scale, node.depth) + 4 / scale)
}

function useReducedMotion() {
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia(REDUCED_MOTION).matches)

  useEffect(() => {
    const media = window.matchMedia(REDUCED_MOTION)
    const update = () => setReducedMotion(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  return reducedMotion
}

export function WallPage({ supabase, joinUrl }: WallPageProps) {
  const [searchParams] = useSearchParams()
  const focusId = searchParams.get('focus')
  const { graph, offline } = useWallSnapshot(supabase)
  const reducedMotion = useReducedMotion()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [cameraReady, setCameraReady] = useState(false)
  const [finishedAnimation, setFinishedAnimation] = useState(0)
  const mapElement = useRef<HTMLDivElement>(null)
  const forceGraph = useRef<ForceGraphMethods<Star, Connection> | undefined>(undefined)
  const camera = useRef({
    initialized: false,
    showedOverview: false,
    interacted: false,
    focusId,
    centeredFocus: false,
  })

  const graphData = cameraReady ? graph?.data ?? EMPTY_GRAPH : EMPTY_GRAPH
  const animateUntil = graph?.animateUntil ?? 0
  const animating = !reducedMotion && animateUntil > finishedAnimation
  const selected = (selectedId && graph?.builders.get(selectedId)) || (focusId && graph?.builders.get(focusId))

  useEffect(() => {
    const element = mapElement.current
    if (!element) return

    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { width, height } = entry.contentRect
      setSize({ width: Math.floor(width), height: Math.floor(height) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!animateUntil) return
    const remaining = Math.max(0, animateUntil - performance.now())
    const timer = window.setTimeout(() => setFinishedAnimation(animateUntil), remaining + 34)
    return () => window.clearTimeout(timer)
  }, [animateUntil])

  function fitMap(duration: number) {
    const padding = Math.min(72, Math.floor(Math.min(size.width, size.height) * 0.15))
    forceGraph.current?.zoomToFit(duration, padding)
  }

  function pinLayout() {
    // Warm up the layout before painting, then anchor each star for subsequent snapshots.
    for (const node of graphData.nodes) {
      node.fx = node.x
      node.fy = node.y
    }
  }

  function updateCamera() {
    const api = forceGraph.current
    if (!api) return

    const view = camera.current
    if (!view.initialized) {
      // The graph automatically changes its default zoom when the node count changes.
      api.zoom(0.9)
      view.initialized = true
      setCameraReady(true)
      return
    }

    if (!cameraReady || !graph || graphData.nodes.some((node) => node.fx === undefined)) return

    if (!view.showedOverview) {
      view.showedOverview = true
      if (!view.interacted && graphData.nodes.length) fitMap(0)
    }

    if (view.focusId !== focusId) {
      view.focusId = focusId
      view.centeredFocus = false
    }

    if (focusId && !view.centeredFocus) {
      const node = graphData.nodes.find(({ id }) => id === focusId)
      if (node?.fx === undefined || node.fy === undefined) return
      view.centeredFocus = true
      api.centerAt(node.fx, node.fy)
    }
  }

  function markInteraction() {
    camera.current.interacted = true
  }

  function moveBackdrop({ x, y, k }: { x: number; y: number; k: number }) {
    const sky = mapElement.current?.parentElement
    if (!sky || reducedMotion) return
    const shiftX = -24 * Math.tanh(x * k / 300)
    const shiftY = -18 * Math.tanh(y * k / 300)
    sky.style.setProperty('--sky-x', shiftX + 'px')
    sky.style.setProperty('--sky-y', shiftY + 'px')
    sky.style.setProperty('--sky-scale', String(1.08 + 0.045 * Math.log2(1 + k)))
  }

  function drawStar(node: NodeObject<Star>, context: CanvasRenderingContext2D, scale: number) {
    const { x, y, enteredAt, id } = node
    if (x === undefined || y === undefined) return

    const highlighted = id === focusId || id === selectedId
    const progress = reducedMotion || enteredAt === undefined ? 1 : Math.min(1, (performance.now() - enteredAt) / STAR_PULSE_MS)
    const pulse = 1 - progress
    const radius = starRadius(scale, node.depth)
    const haloRadius = radius * (highlighted ? 5.5 : 3.7) + (pulse ? 16 * pulse / scale : 0)
    const tinted = highlighted || pulse > 0
    const color = tinted ? GREEN : '234, 245, 255'
    const glow = context.createRadialGradient(x, y, 0, x, y, haloRadius)
    glow.addColorStop(0, `rgba(${color}, ${tinted ? 0.54 : 0.32})`)
    glow.addColorStop(0.33, `rgba(${color}, ${tinted ? 0.2 : 0.07 + 0.05 * node.depth})`)
    glow.addColorStop(1, `rgba(${color}, 0)`)
    context.fillStyle = glow
    paintCircle(context, x, y, haloRadius)

    if (pulse > 0) {
      context.beginPath()
      context.arc(x, y, radius + (5 + 31 * progress) / scale, 0, Math.PI * 2)
      context.lineWidth = 1.7 / scale
      context.strokeStyle = `rgba(${GREEN}, ${0.85 * pulse})`
      context.stroke()
    }

    if (highlighted) {
      context.beginPath()
      context.ellipse(x, y, radius * 2.8, radius * 1.25, -0.48, 0, 2 * Math.PI)
      context.lineWidth = 1 / scale
      context.strokeStyle = '#3ecf8e9c'
      context.stroke()
    }

    context.fillStyle = highlighted ? ACCENT : '#FFFFFF'
    paintCircle(context, x, y, radius)
    const lightX = x - radius * 0.32
    const lightY = y - radius * 0.38
    const surface = context.createRadialGradient(lightX, lightY, 0, x, y, radius)
    surface.addColorStop(0, '#ffffff')
    surface.addColorStop(0.55, highlighted ? '#3ecf8e33' : '#dceaff55')
    surface.addColorStop(1, highlighted ? '#248866' : '#879db8')
    context.fillStyle = surface
    paintCircle(context, x, y, radius)
  }

  function linkColor({ similarity, enteredAt }: Connection) {
    const progress = reducedMotion || enteredAt === undefined ? 1 : Math.min(1, (performance.now() - enteredAt) / LINK_FADE_MS)
    const strength = 0.26 + 0.34 * Math.max(0, Math.min(1, similarity))
    return `rgba(164, 199, 216, ${(strength * progress * (2 - progress)).toFixed(2)})`
  }

  return (
    <main className="orbit-wall">
      <header className="orbit-wall__header">
        <div>
          <h1>Orbit</h1>
          <p>Supabase Builder Day Toronto</p>
        </div>
        <dl className="orbit-wall__counts" aria-live="polite">
          <div>
            <dt>Builders</dt>
            <dd>{graph?.builders.size ?? '—'}</dd>
          </div>
          <div>
            <dt>Constellations</dt>
            <dd>{graph?.constellations ?? '—'}</dd>
          </div>
        </dl>
      </header>

      <section className="orbit-wall__map" aria-label="Builder map">
        <GalaxyBackdrop width={size.width} height={size.height} />
        <div className="orbit-wall__canvas" ref={mapElement} onPointerDownCapture={markInteraction} onWheelCapture={markInteraction}>
          {size.width > 0 && size.height > 0 && (
            <ForceGraph2D<Star, Connection>
              ref={forceGraph}
              graphData={graphData}
              width={size.width}
              height={size.height}
              backgroundColor="transparent"
              linkSource="sourceId"
              linkTarget="targetId"
              nodeRelSize={6}
              nodeCanvasObject={drawStar}
              nodePointerAreaPaint={paintStarPointerArea}
              nodeLabel=""
              onNodeClick={(node) => setSelectedId(node.id)}
              onBackgroundClick={() => setSelectedId(null)}
              showPointerCursor={(object) => !!object}
              linkColor={linkColor}
              linkWidth={1.1}
              enableNodeDrag={false}
              enablePanInteraction
              enableZoomInteraction
              minZoom={0.1}
              maxZoom={4}
              warmupTicks={80}
              cooldownTicks={0}
              onEngineStop={pinLayout}
              onZoom={moveBackdrop}
              onRenderFramePost={updateCamera}
              autoPauseRedraw={cameraReady && !animating}
            />
          )}
        </div>

        <button
          className="orbit-wall__fit"
          type="button"
          disabled={!graphData.nodes.length}
          onClick={() => {
            markInteraction()
            fitMap(reducedMotion ? 0 : 420)
          }}
        >
          Fit map
        </button>

        {!graph?.builders.size && (
          <p className="orbit-wall__empty" role="status">
            {offline ? 'The map is temporarily unavailable.' : graph ? 'Scan to put the first star on the map.' : 'Loading the builder map…'}
          </p>
        )}

        <div className="orbit-wall__map-footer">
          {selected && (
            <article className="orbit-wall__builder">
              <h2>{selected.name}</h2>
              <p>{selected.building}</p>
            </article>
          )}
          <p className="orbit-wall__help">
            {offline && graph ? 'Reconnecting to the map…' : 'Drag to pan · Scroll or pinch to zoom'}
          </p>
        </div>
      </section>

      <aside className="orbit-wall__join">
        <h2>Join Orbit</h2>
        <a className="orbit-wall__qr" href={joinUrl} aria-label="Open the Orbit form">
          <QRCodeSVG value={joinUrl} size={256} marginSize={4} aria-hidden="true" />
        </a>
        <p>Scan to add your project</p>
      </aside>
    </main>
  )
}
