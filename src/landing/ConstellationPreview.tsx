import { useLayoutEffect, useRef, useState } from 'react'

const WIDTH = 760
const HEIGHT = 530
const FRAME_INTERVAL = 1000 / 30

type Point = readonly [x: number, y: number]
type Connection = readonly [from: number, to: number]

type Constellation = {
  name: string
  color: string
  points: readonly Point[]
  connections: readonly Connection[]
}

const constellations: Constellation[] = [
  {
    name: 'Dev tools',
    color: '#67f8b8',
    points: [[378, 268], [318, 225], [355, 179], [421, 197], [468, 249], [441, 313], [358, 335], [286, 294], [407, 369]],
    connections: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [0, 7], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [6, 8], [5, 8]],
  },
  {
    name: 'AI agents',
    color: '#a8a7ff',
    points: [[559, 129], [520, 87], [584, 71], [638, 113], [617, 167], [670, 169], [600, 205], [490, 142]],
    connections: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 7], [1, 2], [1, 7], [2, 3], [3, 4], [3, 5], [4, 5], [4, 6]],
  },
  {
    name: 'Local discovery',
    color: '#67d9f3',
    points: [[170, 181], [108, 163], [137, 108], [207, 121], [225, 190], [169, 236], [93, 241]],
    connections: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 6], [2, 3], [3, 4], [4, 5], [5, 6]],
  },
  {
    name: 'Climate',
    color: '#f5b881',
    points: [[564, 370], [531, 306], [604, 315], [659, 351], [631, 407], [536, 435], [599, 464]],
    connections: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [2, 3], [3, 4], [4, 6], [5, 6]],
  },
  {
    name: 'Creative tools',
    color: '#f29ec9',
    points: [[223, 393], [165, 338], [254, 346], [290, 391], [266, 452], [183, 455], [128, 403]],
    connections: [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 6], [2, 3], [3, 4], [4, 5], [5, 6]],
  },
]

const projectCount = constellations.reduce((sum, group) => sum + group.points.length, 0)

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
}

function halo(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, 'transparent')
  ctx.fillStyle = gradient
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
}

function drawSky(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#070d16'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  halo(ctx, 366, 264, 346, '#194c624b')
  halo(ctx, 538, 118, 260, '#37347947')
  halo(ctx, 388, 305, 240, '#1b6a5155')
  halo(ctx, 192, 414, 190, '#4a305d43')
  halo(ctx, 648, 388, 180, '#9d663422')

  ctx.strokeStyle = '#b4def30c'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = 16; x < WIDTH; x += 32) {
    ctx.moveTo(x, 0)
    ctx.lineTo(x, HEIGHT)
  }
  for (let y = 9; y < HEIGHT; y += 32) {
    ctx.moveTo(0, y)
    ctx.lineTo(WIDTH, y)
  }
  ctx.stroke()

  let seed = 131
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x100000000
  }

  for (let i = 0; i < 390; i += 1) {
    const x = random() * WIDTH
    const y = random() * HEIGHT
    const light = random()
    ctx.fillStyle = `rgba(209, 228, 255, ${0.1 + light * 0.42})`
    circle(ctx, x, y, 0.35 + light * light * 0.95)
    ctx.fill()
  }

  ctx.save()
  ctx.translate(378, 268)
  ctx.rotate(-0.33)
  ctx.lineWidth = 1
  for (const [rx, ry] of [[135, 81], [213, 125], [321, 187]]) {
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
    ctx.strokeStyle = '#9beed724'
    ctx.stroke()
  }
  ctx.restore()
}

function drift(time: number, index: number) {
  const phase = index * 1.7
  const angle = phase + time / (2800 + index * 480)
  const horizontal = Math.sin(angle) - Math.sin(phase)
  const vertical = Math.cos(angle) - Math.cos(phase)
  return { x: horizontal * 15, y: vertical * 11, rotation: horizontal * 0.07 }
}

function drawConstellation(
  ctx: CanvasRenderingContext2D,
  group: Constellation,
  motion: ReturnType<typeof drift>,
  selected: boolean,
  dimmed: boolean,
) {
  const [anchorX, anchorY] = group.points[0]
  ctx.save()
  ctx.globalAlpha = dimmed ? 0.31 : 1
  ctx.translate(anchorX + motion.x, anchorY + motion.y)
  ctx.rotate(motion.rotation)
  ctx.translate(-anchorX, -anchorY)
  halo(ctx, anchorX, anchorY, 105, group.color + (selected ? '35' : '16'))

  ctx.strokeStyle = group.color + (selected ? '9c' : '70')
  ctx.lineWidth = selected ? 1.4 : 1.1
  ctx.beginPath()
  for (const [from, to] of group.connections) {
    ctx.moveTo(...group.points[from])
    ctx.lineTo(...group.points[to])
  }
  ctx.stroke()

  group.points.forEach(([x, y], index) => {
    const anchor = index === 0
    halo(ctx, x, y, anchor ? 34 : 17, group.color + (anchor ? 'b0' : '67'))
    ctx.fillStyle = index % 3 === 1 ? group.color : '#f3faff'
    circle(ctx, x, y, anchor ? 4.1 : 2.05 + (index % 3) * 0.45)
    ctx.fill()
  })

  if (selected) {
    for (const radius of [10, 20]) {
      ctx.strokeStyle = group.color + (radius === 10 ? 'ab' : '41')
      circle(ctx, anchorX, anchorY, radius)
      ctx.stroke()
    }
  }
  ctx.restore()
}

export function ConstellationPreview() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const callout = useRef<HTMLDivElement>(null)
  const elapsed = useRef(0)
  const [selected, setSelected] = useState(0)
  const [paused, setPaused] = useState(false)

  useLayoutEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    const label = callout.current
    const sky = document.createElement('canvas')
    const skyContext = sky.getContext('2d')
    if (!element || !ctx || !label || !skyContext) return

    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let lastFrame = performance.now()
    let labelScaleX = 1
    let labelScaleY = 1

    const draw = () => {
      ctx.drawImage(sky, 0, 0, WIDTH, HEIGHT)
      const time = motionPreference.matches ? 0 : elapsed.current
      for (const [index, group] of constellations.entries()) {
        const motion = drift(time, index)
        drawConstellation(ctx, group, motion, index === selected, selected !== 0 && index !== selected)
        if (index === selected) {
          label.style.setProperty('--drift-x', `${motion.x * labelScaleX}px`)
          label.style.setProperty('--drift-y', `${motion.y * labelScaleY}px`)
        }
      }
    }

    const resize = () => {
      const bounds = element.getBoundingClientRect()
      const pixelRatio = Math.min(window.devicePixelRatio, 2)
      element.width = sky.width = Math.max(1, Math.round(bounds.width * pixelRatio))
      element.height = sky.height = Math.max(1, Math.round(bounds.height * pixelRatio))
      labelScaleX = bounds.width / WIDTH
      labelScaleY = bounds.height / HEIGHT
      ctx.setTransform(element.width / WIDTH, 0, 0, element.height / HEIGHT, 0, 0)
      skyContext.setTransform(sky.width / WIDTH, 0, 0, sky.height / HEIGHT, 0, 0)
      drawSky(skyContext)
      draw()
    }

    const animate = (now: number) => {
      const delta = now - lastFrame
      if (delta >= FRAME_INTERVAL) {
        elapsed.current += Math.min(delta, 75)
        lastFrame = now
        draw()
      }
      frame = requestAnimationFrame(animate)
    }

    const updateMotion = () => {
      cancelAnimationFrame(frame)
      draw()
      if (!paused && !motionPreference.matches) {
        lastFrame = performance.now()
        frame = requestAnimationFrame(animate)
      }
    }

    resize()
    updateMotion()
    motionPreference.addEventListener('change', updateMotion)
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => {
      cancelAnimationFrame(frame)
      motionPreference.removeEventListener('change', updateMotion)
      observer.disconnect()
    }
  }, [paused, selected])

  const group = constellations[selected]
  const [x, y] = group.points[0]

  return (
    <section className="orbit-preview" aria-label="Example builder map">
      <header className="orbit-preview__header">
        <h2>Builder map</h2>
        <div className="orbit-preview__controls">
          <span className="orbit-preview__label">Example map</span>
          <button
            className="orbit-preview__motion"
            type="button"
            aria-label="Pause constellation animation"
            aria-pressed={paused}
            onClick={() => setPaused((previous) => !previous)}
          >
            <span aria-hidden="true" />
          </button>
        </div>
      </header>
      <div className="orbit-preview__sky">
        <canvas ref={canvas} aria-hidden="true" />
        <div
          ref={callout}
          className="orbit-preview__callout"
          style={{ left: `${x / WIDTH * 100}%`, top: `${y / HEIGHT * 100}%`, borderColor: group.color + '65' }}
          aria-hidden="true"
        >
          <span style={{ backgroundColor: group.color }} />
          {group.name}
        </div>
      </div>
      <footer className="orbit-preview__footer">
        <p>{projectCount} example projects <span>·</span> {constellations.length} constellations</p>
        <div className="orbit-preview__legend" aria-label="Explore a sample constellation">
          {constellations.map((item, index) => (
            <button key={item.name} type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}>
              <span style={{ backgroundColor: item.color }} />
              {item.name}
            </button>
          ))}
        </div>
      </footer>
    </section>
  )
}
