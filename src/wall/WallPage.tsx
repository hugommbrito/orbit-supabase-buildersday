import type { SupabaseClient } from '@supabase/supabase-js'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import ForceGraph2D, { type ForceGraphMethods, type NodeObject } from 'react-force-graph-2d'
import { useSearchParams } from 'react-router-dom'
import { GalaxyBackdrop } from './GalaxyBackdrop'
import { useWallSnapshot } from './useWallSnapshot'
import { EMPTY_GRAPH, LINK_FADE_MS, STAR_PULSE_MS, STAR_REPULSION, linkDistance, linkPull, linkStrength, type Connection, type Star } from './wallGraph'
import './wall.css'

type WallPageProps = {
  supabase: SupabaseClient
  joinUrl: string
}

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'
const ACCENT = '#3ECF8E'
const GREEN = '62, 207, 142'
const MIN_ZOOM = 0.1
const MAX_ZOOM = 4
// The zoom slider works in log2 steps on a 0.01 grid, so 100% is reachable.
const ZOOM_RANGE = { min: Math.round(Math.log2(MIN_ZOOM) * 100) / 100, max: Math.log2(MAX_ZOOM) }
const DEFAULT_VIEW: View = { yaw: -18, tilt: 12 }
const DEGREES_PER_PIXEL = 0.4

// Degrees around the vertical axis (yaw) and the horizontal axis (tilt).
type View = { yaw: number; tilt: number }

function wrapDegrees(degrees: number) {
  return ((degrees + 180) % 360 + 360) % 360 - 180
}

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
  paintCircle(context, node.x, node.y, starRadius(scale, node.viewDepth ?? node.depth) + 4 / scale)
}

// The force layout supplies the initial plane. Project the same 3D coordinates
// for drawing, picking, camera focus and fitting, including after live updates:
// spin around the vertical axis, then tilt around the horizontal one.
function projectStar(node: NodeObject<Star>, { yaw, tilt }: View) {
  if (!node.orbit) return
  const spin = yaw * Math.PI / 180
  const pitch = tilt * Math.PI / 180
  const { x, y, z } = node.orbit
  const distance = z * Math.cos(spin) - x * Math.sin(spin)
  node.x = node.fx = x * Math.cos(spin) + z * Math.sin(spin)
  node.y = node.fy = y * Math.cos(pitch) - distance * Math.sin(pitch)
  node.viewDepth = 0.5 + 0.5 * Math.tanh((distance * Math.cos(pitch) + y * Math.sin(pitch)) / 100)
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
  const [view, setView] = useState(DEFAULT_VIEW)
  const [zoom, setZoom] = useState(1)
  const rotateDrag = useRef<{ pointerId: number; x: number; y: number; from: View } | null>(null)
  const hasLayout = useRef(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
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
  const inspectedId = hoveredId || selectedId || focusId
  const selected = inspectedId ? graph?.builders.get(inspectedId) : undefined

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
    const spin = hasLayout.current ? view.yaw * Math.PI / 180 : 0
    const pitch = view.tilt * Math.PI / 180
    for (const node of graphData.nodes) {
      if (node.orbit || node.x === undefined || node.y === undefined) continue
      const depth = (node.depth - 0.5) * Math.max(60, Math.min(280, Math.sqrt(graphData.nodes.length) * 16))
      // Undo the tilt, then the spin, so new stars enter at their simulated
      // screen position even in a rotated view.
      const distance = depth * Math.cos(pitch) - node.y * Math.sin(pitch)
      node.orbit = {
        x: node.x * Math.cos(spin) - distance * Math.sin(spin),
        y: node.y * Math.cos(pitch) + depth * Math.sin(pitch),
        z: node.x * Math.sin(spin) + distance * Math.cos(spin),
      }
      projectStar(node, view)
    }
    if (graphData.nodes.length) hasLayout.current = true
  }

  function rotateTo(next: View) {
    camera.current.interacted = true
    for (const node of graphData.nodes) projectStar(node, next)
    setView(next)
  }

  function zoomTo(scale: number) {
    camera.current.interacted = true
    forceGraph.current?.zoom(scale)
  }

  // Shift-drag rotates instead of panning (see enablePanInteraction).
  function startRotateDrag(event: PointerEvent<HTMLDivElement>) {
    markInteraction()
    if (!event.shiftKey || event.button !== 0) return
    ;(event.target as Element).setPointerCapture(event.pointerId)
    event.currentTarget.dataset.rotating = ''
    rotateDrag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, from: view }
  }

  function rotateWithPointer(event: PointerEvent<HTMLDivElement>) {
    const drag = rotateDrag.current
    if (drag?.pointerId !== event.pointerId) return
    rotateTo({
      yaw: Math.round(wrapDegrees(drag.from.yaw + (event.clientX - drag.x) * DEGREES_PER_PIXEL)),
      tilt: Math.round(Math.max(-90, Math.min(90, drag.from.tilt - (event.clientY - drag.y) * DEGREES_PER_PIXEL))),
    })
  }

  function endRotateDrag(event: PointerEvent<HTMLDivElement>) {
    if (rotateDrag.current?.pointerId !== event.pointerId) return
    rotateDrag.current = null
    delete event.currentTarget.dataset.rotating
  }

  function updateCamera() {
    const api = forceGraph.current
    if (!api) return

    const view = camera.current
    if (!view.initialized) {
      // Configure the layout before the first stars arrive; later data reuses it.
      api.d3Force('link')
        ?.distance((link: Connection) => linkDistance(link.similarity))
        .strength((link: Connection) => linkPull(link.similarity))
      api.d3Force('charge')?.strength(STAR_REPULSION)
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

  function followCamera({ x, y, k }: { x: number; y: number; k: number }) {
    setZoom(Math.round(k * 100) / 100)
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

    const highlighted = id === focusId || id === selectedId || id === hoveredId
    const progress = reducedMotion || enteredAt === undefined ? 1 : Math.min(1, (performance.now() - enteredAt) / STAR_PULSE_MS)
    const pulse = 1 - progress
    const radius = starRadius(scale, node.viewDepth ?? node.depth)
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

  function linkColor({ similarity, enteredAt, sourceId, targetId }: Connection) {
    const progress = reducedMotion || enteredAt === undefined ? 1 : Math.min(1, (performance.now() - enteredAt) / LINK_FADE_MS)
    const active = inspectedId
    const strength = linkStrength(similarity)
    if (active === sourceId || active === targetId) return `rgba(${GREEN}, ${((0.5 + 0.45 * strength) * progress).toFixed(2)})`
    const opacity = active ? 0.07 + 0.15 * strength : 0.14 + 0.58 * strength
    return `rgba(164, 199, 216, ${(opacity * progress * (2 - progress)).toFixed(2)})`
  }

  function linkWidth({ similarity }: Connection) {
    return 0.5 + 1.9 * linkStrength(similarity)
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
        <div
          className="orbit-wall__canvas"
          ref={mapElement}
          onPointerDownCapture={startRotateDrag}
          onPointerMove={rotateWithPointer}
          onPointerUp={endRotateDrag}
          onPointerCancel={endRotateDrag}
          // Shift-click would otherwise extend a text selection across the page.
          onMouseDown={(event) => event.shiftKey && event.preventDefault()}
          onWheelCapture={markInteraction}
        >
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
              onNodeHover={(node) => setHoveredId(node?.id ?? null)}
              onNodeClick={(node) => setSelectedId(node.id)}
              onBackgroundClick={() => setSelectedId(null)}
              showPointerCursor={(object) => !!object}
              linkColor={linkColor}
              linkWidth={linkWidth}
              enableNodeDrag={false}
              enablePanInteraction={(event) => !event.shiftKey}
              enableZoomInteraction
              minZoom={MIN_ZOOM}
              maxZoom={MAX_ZOOM}
              warmupTicks={80}
              cooldownTicks={0}
              onEngineStop={pinLayout}
              onZoom={followCamera}
              onRenderFramePost={updateCamera}
              autoPauseRedraw={cameraReady && !animating}
            />
          )}
        </div>

        <div className="orbit-wall__controls">
          <div className="orbit-wall__view" role="group" aria-label="Galaxy view">
            <label>
              <span>Rotate</span>
              <input type="range" min="-180" max="180" step="1" value={view.yaw}
                aria-valuetext={view.yaw + ' degrees'}
                onChange={(event) => rotateTo({ ...view, yaw: event.currentTarget.valueAsNumber })} />
              <output>{view.yaw}°</output>
            </label>
            <label>
              <span>Tilt</span>
              <input type="range" min="-90" max="90" step="1" value={view.tilt}
                aria-valuetext={view.tilt + ' degrees'}
                onChange={(event) => rotateTo({ ...view, tilt: event.currentTarget.valueAsNumber })} />
              <output>{view.tilt}°</output>
            </label>
            <label>
              <span>Zoom</span>
              <input type="range" min={ZOOM_RANGE.min} max={ZOOM_RANGE.max} step="0.01" value={Math.log2(zoom)}
                aria-valuetext={Math.round(zoom * 100) + ' percent'}
                onChange={(event) => zoomTo(2 ** event.currentTarget.valueAsNumber)} />
              <output>{Math.round(zoom * 100)}%</output>
            </label>
          </div>
          <button
            className="orbit-wall__fit"
            type="button"
            disabled={!graphData.nodes.length}
            onClick={() => {
              rotateTo({ yaw: 0, tilt: DEFAULT_VIEW.tilt })
              fitMap(reducedMotion ? 0 : 420)
            }}
          >
            Fit map
          </button>
        </div>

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
            {offline && graph ? 'Reconnecting to the map…' : 'Drag to pan · Shift-drag to rotate · Scroll or pinch to zoom · Select a star for details'}
          </p>
        </div>
      </section>

      <aside className="orbit-wall__join">
        <h2>Join Orbit</h2>
        <a className="orbit-wall__qr" href={joinUrl} aria-label="Open Orbit">
          <QRCodeSVG value={joinUrl} size={256} marginSize={4} aria-hidden="true" />
        </a>
        <p>Scan to add your project</p>
      </aside>
    </main>
  )
}
